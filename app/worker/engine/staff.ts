// Studio Management actions. Every one needs an active owner or admin, and every change is logged.

import { nowIso, uuid, type Row, type Stmt } from '../db';
import { queueEmail } from '../email';
import { cancelledEmail, coverEmail } from '../messages';
import { addDays, fmtD, fmtT, gbp, londonDate } from '../time';
import { ACTIVE, HOLDS, auditStmt, err, inList, notifyStmt, ok, promote, requireStaff, retrying, sessionStart, updateGuarded, type Ctx, type Result } from './core';

const clsName = (c: Ctx, sessionId: string) => c.db.one<{ name: string }>('select c.name from classes c join sessions s on s.cls = c.id where s.id = ?', sessionId).then(r => r?.name ?? '');

type SessionRow = Row & { cls_name: string; ins_name: string };

/** Sessions with their class and instructor names, for messages. */
const SESSION_COLS = 's.*, cl.name cls_name, i.name ins_name from sessions s join classes cl on cl.id = s.cls join instructors i on i.id = s.ins';
const forMail = (s: SessionRow) => ({ name: s.cls_name, date: s.date, start_time: s.start_time, dur: s.dur, format: s.format, insName: s.ins_name });

/**
 * Everything that cancelling one session writes: credits and payments back, bookings cancelled,
 * everyone told in the app, and an email to everyone who held a place.
 */
function cancelStmts(c: Ctx, s: SessionRow, bookings: Row[], people: Map<string, Row>, reason: string): Stmt[] {
  const stmts: Stmt[] = [];
  for (const bk of bookings) {
    if (bk.pass_id && bk.status === 'confirmed') stmts.push(c.db.sql('insert into ledger (id, pass_id, delta, reason, booking_id, at, by) values (?, ?, 1, ?, ?, ?, ?)',
      uuid(), bk.pass_id, 'Credit returned — class cancelled by studio', bk.id, nowIso(c.now), c.me!.id));
    if (bk.payment_id) stmts.push(c.db.sql(`update payments set status = 'refunded', refunded_at = ?, ver = ? where id = ? and status = 'succeeded'`, nowIso(c.now), uuid(), bk.payment_id));
    stmts.push(...updateGuarded(c, 'bookings', bk, { status: 'cancelled', cancelled_at: nowIso(c.now) }));
    stmts.push(notifyStmt(c, bk.user_id, `Class cancelled: ${s.cls_name} on ${fmtD(s.date)} has been cancelled by the studio${reason ? ` (${reason})` : ''}. Any credit or payment has been returned.`));
    const u = people.get(bk.user_id);
    if (u && u.active && (bk.status === 'confirmed' || bk.status === 'offered')) stmts.push(queueEmail(c.db, { to: u.email, ...cancelledEmail(c.env, u as any, forMail(s), reason), kind: 'cancelled', demo: u.demo }, c.now));
  }
  stmts.push(c.db.sql(`update sessions set status = 'cancelled' where id = ?`, s.id));
  return stmts;
}

/** The live bookings on some sessions, and the people who hold them. */
async function bookingsFor(c: Ctx, ids: string[]) {
  if (!ids.length) return { bookings: [] as Row[], people: new Map<string, Row>() };
  const marks = ids.map(() => '?').join(', ');
  const [bookings, people] = await c.db.reads([
    c.db.sql(`select * from bookings where session_id in (${marks}) and status in ('confirmed', 'waitlisted', 'offered')`, ...ids),
    c.db.sql(`select id, first, email, active, demo from profiles where id in (select user_id from bookings where session_id in (${marks}) and status in ('confirmed', 'waitlisted', 'offered'))`, ...ids),
  ]);
  return { bookings, people: new Map(people.map(p => [p.id, p])) };
}

export async function cancelSession(c: Ctx, a: { p_session: string }): Promise<Result> {
  requireStaff(c);
  return retrying(async () => {
    const s = await c.db.one<SessionRow>(`select ${SESSION_COLS} where s.id = ?`, a.p_session);
    if (!s || s.status === 'cancelled') return err('This session is already cancelled.');
    const { bookings, people } = await bookingsFor(c, [s.id]);
    await c.db.write([...cancelStmts(c, s, bookings, people, ''), auditStmt(c, `Cancelled session ${s.cls_name} ${fmtD(s.date)} ${fmtT(s.start_time)}`)]);
    return ok({ emails: true });
  }, () => null);
}

export async function setAttendance(c: Ctx, a: { p_booking: string; p_status: string }): Promise<Result> {
  requireStaff(c);
  if (!['attended', 'noshow'].includes(a.p_status)) return err('Unknown status.');
  return retrying(async () => {
    const bk = await c.db.one('select * from bookings where id = ?', a.p_booking);
    if (!bk || !['confirmed', 'attended', 'noshow'].includes(bk.status)) return err('Only confirmed bookings can be marked.');
    const [[s], [cu]] = await c.db.reads([c.db.sql('select * from sessions where id = ?', bk.session_id), c.db.sql('select first from profiles where id = ?', bk.user_id)]);
    await c.db.write([...updateGuarded(c, 'bookings', bk, { status: a.p_status }),
      auditStmt(c, `Marked ${cu.first} ${a.p_status === 'noshow' ? 'no-show' : a.p_status} — ${await clsName(c, s.id)} ${fmtD(s.date)}`)]);
    return ok();
  }, () => null);
}

export async function setCapacity(c: Ctx, a: { p_session: string; p_cap: number }): Promise<Result> {
  requireStaff(c);
  const cap = Number(a.p_cap);
  const out = await retrying(async () => {
    const [[s], [held]] = await c.db.reads([
      c.db.sql('select * from sessions where id = ?', a.p_session),
      c.db.sql(`select count(*) n from bookings where session_id = ? and status in (${inList(HOLDS)})`, a.p_session),
    ]);
    if (!s) return err('Session not found.');
    if (!Number.isInteger(cap) || cap < Math.max(held.n, 1)) return err(`${held.n} people are booked — capacity can’t go lower.`);
    await c.db.write([c.db.sql('update sessions set cap = ? where id = ?', cap, s.id), auditStmt(c, `Capacity for ${await clsName(c, s.id)} ${fmtD(s.date)} set to ${cap}`)]);
    return ok();
  }, () => null);
  if (out.ok) await promote(c, a.p_session);
  return out;
}

export async function setSessionInstructor(c: Ctx, a: { p_session: string; p_ins: string }): Promise<Result> {
  requireStaff(c);
  const [[s], [ins]] = await c.db.reads([
    c.db.sql(`select ${SESSION_COLS} where s.id = ?`, a.p_session),
    c.db.sql('select name from instructors where id = ?', a.p_ins),
  ]);
  if (!ins) return err('Instructor not found.');
  if (!s) return err('Session not found.');
  if (s.ins === a.p_ins) return ok();
  const { bookings, people } = await bookingsFor(c, [s.id]);
  await c.db.write([
    c.db.sql('update sessions set ins = ? where id = ?', a.p_ins, s.id),
    ...coverStmts(c, s as SessionRow, ins.name, bookings, people),
    auditStmt(c, `Instructor for ${s.cls_name} ${fmtD(s.date)} changed to ${ins.name}`),
  ]);
  return ok({ emails: true });
}

/** Tells everyone with a confirmed place that someone else is now leading the session. */
function coverStmts(c: Ctx, s: SessionRow, newName: string, bookings: Row[], people: Map<string, Row>): Stmt[] {
  const stmts: Stmt[] = [];
  for (const bk of bookings.filter(x => x.session_id === s.id && x.status === 'confirmed')) {
    stmts.push(notifyStmt(c, bk.user_id, `Instructor change: ${s.cls_name} on ${fmtD(s.date)} will now be led by ${newName}.`));
    const u = people.get(bk.user_id);
    if (u && u.active) stmts.push(queueEmail(c.db, { to: u.email, ...coverEmail(c.env, u as any, forMail(s), newName), kind: 'cover', demo: u.demo }, c.now));
  }
  return stmts;
}

// ---------------------------------------------------------------- closed dates and teacher cover
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const MAX_DAYS = 92;
const span = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
const range = (from: string, to: string) => (from === to ? fmtD(from) : `${fmtD(from)} to ${fmtD(to)}`);

function checkRange(c: Ctx, from: string, to: string): string | null {
  if (!ISO.test(from ?? '') || !ISO.test(to ?? '')) return 'Please choose the first and last day.';
  if (to < from) return 'The last day can’t be before the first.';
  if (from < londonDate(new Date(c.now))) return 'Choose dates from today onwards.';
  if (span(from, to) > MAX_DAYS) return `That’s more than ${MAX_DAYS} days. Add it in shorter stretches.`;
  return null;
}

/**
 * Closes the studio for some days: records the closure, so no sessions can be added on them, and
 * cancels the sessions already on them, returning everyone's credit or payment. All one batch.
 */
export async function addClosure(c: Ctx, a: { p_start: string; p_end: string; p_reason?: string }): Promise<Result> {
  requireStaff(c);
  const from = a.p_start, to = a.p_end || a.p_start, reason = String(a.p_reason ?? '').trim().slice(0, 80);
  const bad = checkRange(c, from, to);
  if (bad) return err(bad);
  return retrying(async () => {
    const sessions = (await c.db.all<SessionRow>(`select ${SESSION_COLS} where s.date between ? and ? and s.status = 'scheduled'`, from, to))
      .filter(s => sessionStart(s) > c.now);
    const { bookings, people } = await bookingsFor(c, sessions.map(s => s.id));
    const stmts: Stmt[] = [c.db.sql('insert into closures (id, start_date, end_date, reason, created_at, by) values (?, ?, ?, ?, ?, ?)', uuid(), from, to, reason, nowIso(c.now), c.me!.id)];
    for (const s of sessions) stmts.push(...cancelStmts(c, s, bookings.filter(b => b.session_id === s.id), people, reason || 'the studio is closed'));
    const told = new Set(bookings.map(b => b.user_id)).size;
    stmts.push(auditStmt(c, `Studio closed ${range(from, to)}${reason ? ` (${reason})` : ''}: ${sessions.length} session${sessions.length === 1 ? '' : 's'} cancelled`));
    await c.db.write(stmts);
    return ok({ cancelled: sessions.length, told, emails: true });
  }, () => null);
}

/** Opens the days again. Sessions it cancelled stay cancelled: add new ones if needed. */
export async function removeClosure(c: Ctx, a: { p_id: string }): Promise<Result> {
  requireStaff(c);
  const cl = await c.db.one('select * from closures where id = ?', a.p_id);
  if (!cl) return err('That closure has already been removed.');
  await c.db.write([c.db.sql('delete from closures where id = ?', cl.id), auditStmt(c, `Studio reopened ${range(cl.start_date, cl.end_date)}`)]);
  return ok();
}

/**
 * Time off for an instructor: their sessions between two dates go to another instructor, or are
 * cancelled. A session isn't handed to someone who already teaches at an overlapping time.
 */
export async function coverInstructor(c: Ctx, a: { p_from: string; p_to?: string | null; p_start: string; p_end: string }): Promise<Result> {
  requireStaff(c);
  const from = a.p_start, to = a.p_end || a.p_start;
  const bad = checkRange(c, from, to);
  if (bad) return err(bad);
  if (a.p_to && a.p_to === a.p_from) return err('Choose someone else to cover.');
  const [[away], [cover]] = await c.db.reads([
    c.db.sql('select * from instructors where id = ?', a.p_from),
    c.db.sql('select * from instructors where id = ?', a.p_to ?? ''),
  ]);
  if (!away) return err('Instructor not found.');
  if (a.p_to && !cover) return err('Choose who will cover.');
  return retrying(async () => {
    const [theirs, coverOwn] = await c.db.reads([
      c.db.sql(`select ${SESSION_COLS} where s.ins = ? and s.date between ? and ? and s.status = 'scheduled' order by s.date, s.start_time`, away.id, from, to),
      c.db.sql(`select * from sessions where ins = ? and date between ? and ? and status = 'scheduled'`, cover?.id ?? '', from, to),
    ]);
    const upcoming = (theirs as SessionRow[]).filter(s => sessionStart(s) > c.now);
    if (!upcoming.length) return err(`${away.name} has no upcoming sessions on those days.`);
    const clash = (s: Row) => coverOwn.some(o => o.date === s.date && sessionStart(o) < sessionStart(s) + s.dur * 60_000 && sessionStart(s) < sessionStart(o) + o.dur * 60_000);
    const moving = cover ? upcoming.filter(s => !clash(s)) : upcoming;
    const clashes = upcoming.length - moving.length;
    const { bookings, people } = await bookingsFor(c, moving.map(s => s.id));
    const stmts: Stmt[] = [];
    for (const s of moving) {
      if (cover) stmts.push(c.db.sql('update sessions set ins = ? where id = ? and ins = ?', cover.id, s.id, away.id), ...coverStmts(c, s, cover.name, bookings, people));
      else stmts.push(...cancelStmts(c, s, bookings.filter(b => b.session_id === s.id), people, `${away.name} is away`));
    }
    const n = `${moving.length} session${moving.length === 1 ? '' : 's'}`;
    stmts.push(auditStmt(c, cover ? `${away.name} away ${range(from, to)}: ${n} handed to ${cover.name}` : `${away.name} away ${range(from, to)}: ${n} cancelled`));
    await c.db.write(stmts);
    const msg = cover
      ? `${n} handed to ${cover.name}.${clashes ? ` ${clashes} weren’t, because ${cover.name} already teaches then: change those on the timetable.` : ''}`
      : `${n} cancelled and everyone booked has been told.`;
    return ok({ moved: moving.length, clashes, msg, emails: true });
  }, () => null);
}

export async function setSessionWaitlist(c: Ctx, a: { p_session: string; p_open: boolean }): Promise<Result> {
  requireStaff(c);
  const s = await c.db.one('select * from sessions where id = ?', a.p_session);
  if (!s) return err('Session not found.');
  await c.db.write([c.db.sql('update sessions set waitlist = ? where id = ?', !!a.p_open, s.id),
    auditStmt(c, `Waitlist ${a.p_open ? 'enabled' : 'disabled'} for ${await clsName(c, s.id)} ${fmtD(s.date)}`)]);
  return ok();
}

export async function manualBook(c: Ctx, a: { p_session: string; p_user: string }): Promise<Result> {
  requireStaff(c);
  return retrying(async () => {
    const [[s], [cl], [cu], [ex], [held]] = await c.db.reads([
      c.db.sql('select * from sessions where id = ?', a.p_session),
      c.db.sql('select c.name from classes c join sessions s on s.cls = c.id where s.id = ?', a.p_session),
      c.db.sql('select * from profiles where id = ? and active = 1', a.p_user),
      c.db.sql(`select id from bookings where user_id = ? and session_id = ? and status in (${inList(ACTIVE)})`, a.p_user, a.p_session),
      c.db.sql(`select count(*) n from bookings where session_id = ? and status in (${inList(HOLDS)})`, a.p_session),
    ]);
    if (!s || s.status === 'cancelled') return err('This session has been cancelled.');
    if (!cu) return err('Customer not found.');
    if (ex) return err('Already booked or waitlisted.');
    if (held.n >= s.cap) return err('This session is full — increase capacity first.');
    await c.db.write([
      c.db.sql(`insert into bookings (id, user_id, session_id, status, method, created, ver) values (?, ?, ?, 'confirmed', 'manual', ?, ?)`, uuid(), cu.id, s.id, nowIso(c.now), uuid()),
      notifyStmt(c, cu.id, `The studio has booked you onto ${cl.name}, ${fmtD(s.date)} at ${fmtT(s.start_time)}.`),
      auditStmt(c, `Manual booking: ${cu.first} ${cu.last} onto ${cl.name} ${fmtD(s.date)}`),
    ]);
    return ok();
  }, r => (r === 'session-full' ? err('This session is full — increase capacity first.') : r === 'session-cancelled' ? err('This session has been cancelled.') : r === 'duplicate' ? err('Already booked or waitlisted.') : null));
}

/** A made-up but steady Zoom address for online sessions (demo). */
export const zoomLink = (seed: string) => {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0;
  return 'https://zoom.us/j/' + String(h % 10_000_000_000).padStart(10, '7');
};

export async function createSessions(c: Ctx, a: { p_cls: string; p_date: string; p_start: string; p_cap: number; p_repeat: number }): Promise<Result> {
  requireStaff(c);
  const cl = await c.db.one('select * from classes where id = ?', a.p_cls);
  if (!cl) return err('Class not found.');
  const cap = Number(a.p_cap), repeat = Number(a.p_repeat);
  if (!cap || cap < 1 || !a.p_start || !/^\d{1,2}:\d{2}/.test(a.p_start)) return err('Please add a start time and capacity.');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(a.p_date ?? '')) return err('Please choose a date.');
  if (!(repeat >= 1 && repeat <= 52)) return err('Repeat must be between 1 and 52 weeks.');
  const start = a.p_start.slice(0, 5).padStart(5, '0');
  const closures = await c.db.all('select start_date, end_date from closures where end_date >= ? and start_date <= ?', a.p_date, addDays(a.p_date, (repeat - 1) * 7));
  const closed = (d: string) => closures.some(x => x.start_date <= d && d <= x.end_date);
  const dates = Array.from({ length: repeat }, (_, w) => addDays(a.p_date, w * 7));
  const open = dates.filter(d => !closed(d)), skipped = dates.length - open.length;
  if (!open.length) return err(repeat > 1 ? 'The studio is closed on all of those dates.' : 'The studio is closed that day.');
  const stmts: Stmt[] = [];
  for (const d of open) {
    const id = uuid();
    stmts.push(c.db.sql('insert into sessions (id, cls, date, start_time, dur, cap, ins, format) values (?, ?, ?, ?, ?, ?, ?, ?)', id, cl.id, d, start, cl.dur, cap, cl.ins, cl.format));
    if (cl.format !== 'In studio') stmts.push(c.db.sql('insert into session_links (session_id, link) values (?, ?)', id, zoomLink(d + start + id)));
  }
  stmts.push(auditStmt(c, `Created ${open.length} session${open.length > 1 ? 's' : ''} of ${cl.name} from ${fmtD(open[0])} at ${fmtT(start)}${skipped ? ` (${skipped} skipped: studio closed)` : ''}`));
  await c.db.write(stmts);
  return ok({ count: open.length, skipped });
}

export async function adjustCredits(c: Ctx, a: { p_pass: string; p_delta: number; p_reason: string }): Promise<Result> {
  requireStaff(c);
  const reason = (a.p_reason ?? '').trim(), delta = Math.trunc(Number(a.p_delta) || 0);
  if (!reason) return err('Please give a reason — it’s kept in the audit log.');
  if (!delta) return err('Choose how many credits to add or remove.');
  const [[pp], [bal]] = await c.db.reads([
    c.db.sql('select p.*, pr.name pname, u.first from passes p join products pr on pr.id = p.product join profiles u on u.id = p.user_id where p.id = ?', a.p_pass),
    c.db.sql('select coalesce(sum(delta), 0) n from ledger where pass_id = ?', a.p_pass),
  ]);
  if (!pp) return err('Pass not found.');
  if (bal.n + delta < 0) return err('Balance can’t go below zero.');
  const sign = delta > 0 ? '+' : '';
  return retrying(async () => {
    await c.db.write([
      c.db.sql('insert into ledger (id, pass_id, delta, reason, at, by) values (?, ?, ?, ?, ?, ?)', uuid(), pp.id, delta, `Manual adjustment: ${reason}`, nowIso(c.now), c.me!.id),
      notifyStmt(c, pp.user_id, `Your ${pp.pname} was adjusted by ${sign}${delta} credit${Math.abs(delta) > 1 ? 's' : ''}.`),
      auditStmt(c, `Credits ${sign}${delta} on ${pp.first}’s ${pp.pname} — “${reason}”`),
    ]);
    return ok();
  }, r => (r === 'no-credits' ? err('Balance can’t go below zero.') : null));
}

export async function grantCompCredit(c: Ctx, a: { p_user: string }): Promise<Result> {
  requireStaff(c);
  const [[cu], [pr]] = await c.db.reads([
    c.db.sql('select * from profiles where id = ?', a.p_user),
    // The smallest adult pass on the books sets how long a complimentary credit lasts.
    c.db.sql(`select * from products where scope = 'adult' order by credits, sort limit 1`),
  ]);
  if (!cu) return err('Customer not found.');
  if (!pr) return err('Add a pass type first — a complimentary credit is kept on one.');
  const passId = uuid();
  await c.db.write([
    c.db.sql('insert into passes (id, user_id, product, purchased, expires, total, comp) values (?, ?, ?, ?, ?, 1, 1)', passId, cu.id, pr.id, nowIso(c.now), nowIso(c.now + pr.weeks * 7 * 86_400_000)),
    c.db.sql('insert into ledger (id, pass_id, delta, reason, at, by) values (?, ?, 1, ?, ?, ?)', uuid(), passId, 'Complimentary credit from studio', nowIso(c.now), c.me!.id),
    notifyStmt(c, cu.id, 'The studio has added a complimentary class credit to your account.'),
    auditStmt(c, `Granted 1 complimentary credit to ${cu.first} ${cu.last}`),
  ]);
  return ok();
}

export async function saveCustomerNote(c: Ctx, a: { p_user: string; p_notes: string }): Promise<Result> {
  requireStaff(c);
  const cu = await c.db.one('select * from profiles where id = ?', a.p_user);
  if (!cu) return err('Customer not found.');
  await c.db.write([
    c.db.sql('insert into customer_notes (user_id, notes, updated_at) values (?, ?, ?) on conflict (user_id) do update set notes = excluded.notes, updated_at = excluded.updated_at', cu.id, a.p_notes ?? '', nowIso(c.now)),
    auditStmt(c, `Updated internal notes for ${cu.first} ${cu.last}`),
  ]);
  return ok();
}

export async function setCustomerActive(c: Ctx, a: { p_user: string; p_active: boolean }): Promise<Result> {
  requireStaff(c);
  const cu = await c.db.one('select * from profiles where id = ?', a.p_user);
  if (!cu || cu.role !== 'customer') return err('Only customer accounts can be changed here.');
  const stmts: Stmt[] = [c.db.sql('update profiles set active = ? where id = ?', !!a.p_active, cu.id),
    auditStmt(c, `${a.p_active ? 'Reactivated' : 'Deactivated'} account ${cu.email}`)];
  // A deactivated account is signed out everywhere.
  if (!a.p_active) stmts.push(c.db.sql(`delete from sign_ins where user_id = ? and kind = 'session'`, cu.id));
  await c.db.write(stmts);
  return ok();
}

export async function setRequestStatus(c: Ctx, a: { p_request: string; p_status: string }): Promise<Result> {
  requireStaff(c);
  if (!['accepted', 'declined', 'completed'].includes(a.p_status)) return err('Unknown status.');
  const r = await c.db.one('select r.*, s.name sname, u.first from requests r left join services s on s.id = r.service join profiles u on u.id = r.user_id where r.id = ?', a.p_request);
  if (!r) return err('Request not found.');
  const sname = r.enquiry ?? r.sname ?? r.service;
  const msg = a.p_status === 'accepted' ? `Your ${sname} appointment for ${fmtD(r.date)} (${String(r.slot).toLowerCase()}) is confirmed.`
    : a.p_status === 'declined' ? `We can’t offer your requested ${sname} time — please get in touch to find another.` : `Thanks for visiting for ${sname}.`;
  await c.db.write([c.db.sql('update requests set status = ? where id = ?', a.p_status, r.id), notifyStmt(c, r.user_id, msg),
    auditStmt(c, `Appointment request ${a.p_status}: ${r.first} — ${sname}`)]);
  return ok();
}

export async function refundPayment(c: Ctx, a: { p_payment: string }): Promise<Result> {
  requireStaff(c);
  return retrying(async () => {
    const p = await c.db.one('select * from payments where id = ?', a.p_payment);
    if (!p || p.status !== 'succeeded') return err('Only successful payments can be refunded.');
    await c.db.write([...updateGuarded(c, 'payments', p, { status: 'refunded', refunded_at: nowIso(c.now) }),
      notifyStmt(c, p.user_id, `Refund issued: ${gbp(p.amount)} for ${p.label} (test mode).`),
      auditStmt(c, `Refunded ${gbp(p.amount)} — ${p.label} (${p.ref})`)]);
    return ok();
  }, () => null);
}

const toggle = (table: string, col: string, what: (r: Row, on: boolean) => string, notFound: string) =>
  async (c: Ctx, id: string, on: boolean): Promise<Result> => {
    requireStaff(c);
    const r = await c.db.one(`select * from ${table} where id = ?`, id);
    if (!r) return err(notFound);
    await c.db.write([c.db.sql(`update ${table} set ${col} = ? where id = ?`, !!on, id), auditStmt(c, what(r, on))]);
    return ok();
  };
const setEventPublished = toggle('events', 'published', (e, on) => `${on ? 'Published' : 'Unpublished'} event ${e.name}`, 'Event not found.');
const setProductOnSale = toggle('products', 'on_sale', (p, on) => `${p.name} ${on ? 'put on sale' : 'withdrawn from sale'}`, 'Pass not found.');
const setInstructorActive = toggle('instructors', 'active', (i, on) => `${on ? 'Reactivated' : 'Deactivated'} instructor ${i.name}`, 'Instructor not found.');
const setClassActive = toggle('classes', 'active', (x, on) => `${on ? 'Restored' : 'Archived'} class ${x.name}`, 'Class not found.');

export async function setProductPrice(c: Ctx, a: { p_product: string; p_price: number }): Promise<Result> {
  requireStaff(c);
  const price = Number(a.p_price);
  if (!Number.isInteger(price) || price < 0) return err('Enter a valid price.');
  const p = await c.db.one('select * from products where id = ?', a.p_product);
  if (!p) return err('Pass not found.');
  await c.db.write([c.db.sql('update products set price = ? where id = ?', price, p.id), auditStmt(c, `${p.name} price changed ${gbp(p.price)} → ${gbp(price)} (past purchases unchanged)`)]);
  return ok();
}

export async function setSettings(c: Ctx, a: { p_cancel_hours: number; p_offer_hours: number; p_reminders: boolean }): Promise<Result> {
  requireStaff(c);
  const prev = (await c.db.one('select * from settings where id = 1'))!;
  const ch = Number(a.p_cancel_hours), oh = Number(a.p_offer_hours), rem = !!a.p_reminders;
  if (!Number.isInteger(ch) || !Number.isInteger(oh) || ch < 0 || ch > 72 || oh < 1 || oh > 24) return err('That value is out of range.');
  const stmts: Stmt[] = [c.db.sql('update settings set cancel_hours = ?, offer_hours = ?, reminders = ? where id = 1', ch, oh, rem)];
  if (prev.cancel_hours !== ch) stmts.push(auditStmt(c, `Cancellation notice set to ${ch} hours`));
  if (prev.offer_hours !== oh) stmts.push(auditStmt(c, `Waitlist claim window set to ${oh} hours`));
  if (!!prev.reminders !== rem) stmts.push(auditStmt(c, `Class reminders ${rem ? 'enabled' : 'disabled'}`));
  await c.db.write(stmts);
  return ok();
}

export async function setKidsCategory(c: Ctx, a: { p_cat: string | null }): Promise<Result> {
  requireStaff(c);
  const v = (a.p_cat ?? '').trim() || null;
  await c.db.write([c.db.sql('update settings set kids_category = ? where id = 1', v), auditStmt(c, v ? `Kids passes set to cover ${v}` : 'Kids passes set to cover no category')]);
  return ok();
}

export async function logExport(c: Ctx, a: { p_days: number }): Promise<Result> {
  requireStaff(c);
  await c.db.write([auditStmt(c, `Exported bookings CSV (last ${Number(a.p_days) || 0} days)`)]);
  return ok();
}

// ---------------------------------------------------------------- classes and instructors
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
async function newRefId(c: Ctx, table: 'classes' | 'instructors', name: string) {
  const base = slugify(name) || 'item';
  const taken = new Set((await c.db.all<{ id: string }>(`select id from ${table} where id = ? or id like ?`, base, base + '-%')).map(r => r.id));
  let v = base;
  for (let n = 2; taken.has(v); n++) v = `${base}-${n}`;
  return v;
}
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();

export async function saveInstructor(c: Ctx, a: { p_id?: string | null; p_name: string; p_role?: string; p_bio?: string }): Promise<Result> {
  requireStaff(c);
  const name = (a.p_name ?? '').trim();
  if (!name) return err('Please enter the instructor’s name.');
  const role = (a.p_role ?? '').trim() || 'Yoga Instructor', bio = (a.p_bio ?? '').trim(), ini = initials(name);
  if (!a.p_id) {
    const id = await newRefId(c, 'instructors', name);
    await c.db.write([c.db.sql('insert into instructors (id, name, role, ini, bio, sort) values (?, ?, ?, ?, ?, (select coalesce(max(sort), 0) + 1 from instructors))', id, name, role, ini, bio),
      auditStmt(c, `Added instructor ${name}`)]);
    return ok({ id });
  }
  if (!(await c.db.one('select id from instructors where id = ?', a.p_id))) return err('Instructor not found.');
  await c.db.write([c.db.sql('update instructors set name = ?, role = ?, ini = ?, bio = ? where id = ?', name, role, ini, bio, a.p_id), auditStmt(c, `Updated instructor ${name}`)]);
  return ok({ id: a.p_id });
}

export async function removeInstructor(c: Ctx, a: { p_id: string }): Promise<Result> {
  requireStaff(c);
  const [[i], [used]] = await c.db.reads([
    c.db.sql('select * from instructors where id = ?', a.p_id),
    c.db.sql('select (exists (select 1 from classes where ins = ?) or exists (select 1 from sessions where ins = ?)) n', a.p_id, a.p_id),
  ]);
  if (!i) return err('Instructor not found.');
  if (used.n) {
    await c.db.write([c.db.sql('update instructors set active = 0 where id = ?', i.id), auditStmt(c, `Archived instructor ${i.name}`)]);
    return ok({ archived: true, msg: `${i.name} teaches classes on record, so they are now hidden. Reassign their classes if needed.` });
  }
  await c.db.write([c.db.sql('delete from instructors where id = ?', i.id), auditStmt(c, `Removed instructor ${i.name}`)]);
  return ok({ msg: `${i.name} has been removed.` });
}

export async function saveClass(c: Ctx, a: Record<string, any>): Promise<Result> {
  requireStaff(c);
  const name = String(a.p_name ?? '').trim(), cat = String(a.p_cat ?? '').trim(), dur = Number(a.p_dur), price = Number(a.p_price);
  if (!name) return err('Please enter a class name.');
  if (!cat) return err('Please choose a category.');
  if (!(await c.db.one('select id from instructors where id = ?', a.p_ins ?? ''))) return err('Please choose an instructor.');
  if (!(dur >= 15 && dur <= 240)) return err('Length must be 15 to 240 minutes.');
  if (!Number.isInteger(price) || price < 0) return err('Enter a valid price.');
  if (!['In studio', 'Online', 'Hybrid'].includes(a.p_format)) return err('Please choose a format.');
  const level = String(a.p_level ?? '').trim() || 'All levels', pass = a.p_pass ?? true;
  const descr = String(a.p_descr ?? '').trim(), access = String(a.p_access ?? '').trim();
  if (!a.p_id) {
    const id = await newRefId(c, 'classes', name);
    await c.db.write([c.db.sql('insert into classes (id, name, cat, ins, dur, level, price, pass, format, img, descr, access) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, name, cat, a.p_ins, dur, level, price, !!pass, a.p_format, a.p_img || 'assets/studio-mats.png', descr, access),
      auditStmt(c, `Added class ${name} (${gbp(price)}, ${dur} min)`)]);
    return ok({ id });
  }
  if (!(await c.db.one('select id from classes where id = ?', a.p_id))) return err('Class not found.');
  await c.db.write([c.db.sql('update classes set name = ?, cat = ?, ins = ?, dur = ?, level = ?, price = ?, pass = ?, format = ?, img = coalesce(nullif(?, \'\'), img), descr = ?, access = ? where id = ?',
    name, cat, a.p_ins, dur, level, price, !!pass, a.p_format, a.p_img ?? '', descr, access, a.p_id), auditStmt(c, `Updated class ${name}`)]);
  return ok({ id: a.p_id });
}

export async function removeClass(c: Ctx, a: { p_id: string }): Promise<Result> {
  requireStaff(c);
  const [[cl], sessions] = await c.db.reads([c.db.sql('select * from classes where id = ?', a.p_id), c.db.sql('select * from sessions where cls = ?', a.p_id)]);
  if (!cl) return err('Class not found.');
  if (sessions.length) {
    const upcoming = sessions.filter(s => s.status === 'scheduled' && sessionStart(s) > c.now).length;
    await c.db.write([c.db.sql('update classes set active = 0 where id = ?', cl.id), auditStmt(c, `Archived class ${cl.name}`)]);
    const note = upcoming ? ` ${upcoming} upcoming session(s) are still on the timetable; cancel them from the Timetable if needed.` : '';
    return ok({ archived: true, msg: `${cl.name} has sessions on record, so it is now archived.${note}` });
  }
  await c.db.write([c.db.sql('delete from classes where id = ?', cl.id), auditStmt(c, `Removed class ${cl.name}`)]);
  return ok({ msg: `${cl.name} has been removed.` });
}

export const staffActions: Record<string, (c: Ctx, a: any) => Promise<Result>> = {
  cancel_session: cancelSession,
  set_attendance: setAttendance,
  set_capacity: setCapacity,
  set_session_instructor: setSessionInstructor,
  set_session_waitlist: setSessionWaitlist,
  manual_book: manualBook,
  create_sessions: createSessions,
  adjust_credits: adjustCredits,
  grant_comp_credit: grantCompCredit,
  save_customer_note: saveCustomerNote,
  set_customer_active: setCustomerActive,
  set_request_status: setRequestStatus,
  refund_payment: refundPayment,
  set_event_published: (c, a) => setEventPublished(c, a.p_event, a.p_published),
  set_product_on_sale: (c, a) => setProductOnSale(c, a.p_product, a.p_on_sale),
  set_product_price: setProductPrice,
  set_instructor_active: (c, a) => setInstructorActive(c, a.p_ins, a.p_active),
  set_settings: setSettings,
  set_kids_category: setKidsCategory,
  log_export: logExport,
  save_instructor: saveInstructor,
  remove_instructor: removeInstructor,
  save_class: saveClass,
  set_class_active: (c, a) => setClassActive(c, a.p_id, a.p_active),
  remove_class: removeClass,
  add_closure: addClosure,
  remove_closure: removeClosure,
  cover_instructor: coverInstructor,
};
