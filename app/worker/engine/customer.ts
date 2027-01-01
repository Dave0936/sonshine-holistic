// Customer actions: the same rules, wording and answers as the Postgres functions they replace
// (supabase/migrations/20261014170100_functions.sql), with the database's triggers as the last word
// when two people act at once.

import { nowIso, uuid, type Row, type Stmt } from '../db';
import { fmtD, fmtT, gbp, londonDate, londonMs } from '../time';
import { ACTIVE, HOLDS, activeMe, auditStmt, err, inList, notifyStmt, ok, promote, retrying, sessionStart, testPayment, updateGuarded, type Ctx, type Result } from './core';

const DECLINED = 'Your card was declined (test card 4000 0000 0000 0002).';

const passCovers = (product: Row, cls: Row, kidsCategory: string | null) =>
  product.scope === 'kids' ? kidsCategory != null && cls.cat === kidsCategory : !!cls.pass;

export async function bookClass(c: Ctx, a: { p_session: string; p_method: string; p_pass?: string | null; p_card?: string }): Promise<Result> {
  const me = activeMe(c);
  if (!me) return err(c.me ? 'This account has been deactivated. Please contact the studio.' : 'Please sign in to book.');
  return retrying(async () => {
    const [[s], [cl], [ex], [held], [set], [pp], [bal]] = await c.db.reads([
      c.db.sql('select * from sessions where id = ?', a.p_session),
      c.db.sql('select c.* from classes c join sessions s on s.cls = c.id where s.id = ?', a.p_session),
      c.db.sql(`select * from bookings where user_id = ? and session_id = ? and status in (${inList(ACTIVE)})`, me.id, a.p_session),
      c.db.sql(`select count(*) n from bookings where session_id = ? and status in (${inList(HOLDS)})`, a.p_session),
      c.db.sql('select * from settings where id = 1'),
      c.db.sql('select p.*, pr.scope from passes p join products pr on pr.id = p.product where p.id = ? and p.user_id = ?', a.p_pass ?? '', me.id),
      c.db.sql('select coalesce(sum(delta), 0) n from ledger where pass_id = ?', a.p_pass ?? ''),
    ]);
    if (!s || s.status === 'cancelled') return err('This session has been cancelled.');
    if (sessionStart(s) < c.now) return err('This class has already started.');
    if (ex && ['confirmed', 'attended', 'noshow'].includes(ex.status)) return err('You already have a place on this class.', { dup: true });
    const claiming = ex?.status === 'offered';
    if (ex?.status === 'offered' && Date.parse(ex.offer_until) < c.now) {
      await promote(c, s.id);
      return err('Sorry — this offer has lapsed and the place has passed to the next person.');
    }
    if (!claiming && held.n >= s.cap) return err('Sorry — the last place has just been taken. You can join the waitlist instead.', { full: true });

    const bookingId = ex?.id ?? uuid();
    const stmts: Stmt[] = [];
    let pay: ReturnType<typeof testPayment> | null = null;
    if (a.p_method === 'pass') {
      if (!pp) return err('Pass not found.');
      if (Date.parse(pp.expires) < c.now) return err('This pass has expired.');
      if (!passCovers(pp, cl, set.kids_category)) return err('This pass can’t be used for this class.');
      if (bal.n < 1) return err('There aren’t enough credits on this pass.');
    } else if (a.p_method === 'card') {
      if (cl.price <= 0) return err('This class is free — no payment needed.');
      pay = testPayment(c, { user: me.id, amount: cl.price, kind: 'Class', label: `${cl.name} · ${fmtD(s.date)}`, card: a.p_card ?? 'ok', bookingId });
      if (pay.status === 'failed') {
        await c.db.write([pay.stmt]);
        return err(`${DECLINED} No booking was made and you have not been charged.`);
      }
      stmts.push(pay.stmt);
    } else if (a.p_method === 'free') {
      if (cl.price > 0) return err('This class isn’t free — please choose a way to pay.');
    } else return err('Please choose how to pay.');

    const fields = { status: 'confirmed', method: a.p_method, pass_id: a.p_method === 'pass' ? pp.id : null, payment_id: pay?.id ?? null, amount: pay?.amount ?? 0, offer_until: null };
    if (ex) stmts.push(...updateGuarded(c, 'bookings', ex, fields));
    else stmts.push(c.db.sql('insert into bookings (id, user_id, session_id, status, method, pass_id, payment_id, amount, created, ver) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      bookingId, me.id, s.id, fields.status, fields.method, fields.pass_id, fields.payment_id, fields.amount, nowIso(c.now), uuid()));
    if (fields.pass_id) stmts.push(c.db.sql('insert into ledger (id, pass_id, delta, reason, booking_id, at) values (?, ?, -1, ?, ?, ?)', uuid(), fields.pass_id, `${cl.name} · ${fmtD(s.date)}`, bookingId, nowIso(c.now)));
    stmts.push(notifyStmt(c, me.id, `Booking confirmed: ${cl.name}, ${fmtD(s.date)} at ${fmtT(s.start_time)}.`));
    await c.db.write(stmts);
    return ok({ booking_id: bookingId });
  }, r =>
    r === 'session-full' ? err('Sorry — the last place has just been taken. You can join the waitlist instead.', { full: true })
    : r === 'session-cancelled' ? err('This session has been cancelled.')
    : r === 'duplicate' ? err('You already have a place on this class.', { dup: true })
    : r === 'no-credits' ? err('There aren’t enough credits on this pass.')
    : null);
}

export async function joinWaitlist(c: Ctx, a: { p_session: string }): Promise<Result> {
  const me = activeMe(c);
  if (!me) return err('Please sign in to join the waitlist.');
  const out = await retrying(async () => {
    const [[s], [cl], [ex], [w]] = await c.db.reads([
      c.db.sql('select * from sessions where id = ?', a.p_session),
      c.db.sql('select c.name from classes c join sessions s on s.cls = c.id where s.id = ?', a.p_session),
      c.db.sql(`select id from bookings where user_id = ? and session_id = ? and status in (${inList(ACTIVE)})`, me.id, a.p_session),
      c.db.sql(`select count(*) n from bookings where session_id = ? and status = 'waitlisted'`, a.p_session),
    ]);
    if (!s || s.status === 'cancelled') return err('This session has been cancelled.');
    if (sessionStart(s) < c.now) return err('This class has already started.');
    if (!s.waitlist) return err('The waitlist isn’t open for this session.');
    if (ex) return err('You’re already on this class or its waitlist.');
    const pos = w.n + 1;
    await c.db.write([
      c.db.sql(`insert into bookings (id, user_id, session_id, status, created, ver) values (?, ?, ?, 'waitlisted', ?, ?)`, uuid(), me.id, s.id, nowIso(c.now), uuid()),
      notifyStmt(c, me.id, `You’re number ${pos} on the waitlist for ${cl.name}.`),
    ]);
    return ok({ pos });
  }, r => (r === 'duplicate' ? err('You’re already on this class or its waitlist.') : null));
  if (out.ok) await promote(c, a.p_session); // in case a place is already free
  return out;
}

/** Customers cancel their own bookings; staff (from Studio Management) anyone's, optionally restoring credit inside the notice period. */
export async function cancelBooking(c: Ctx, a: { p_booking: string; p_override?: boolean }): Promise<Result> {
  const me = activeMe(c);
  if (!me) return err('Please sign in.');
  const staff = c.staff && (me.role === 'owner' || me.role === 'admin');
  let sessionId = '';
  const out = await retrying(async () => {
    const [[bk]] = await c.db.reads([c.db.sql('select * from bookings where id = ?', a.p_booking)]);
    if (!bk) return err('Booking not found.');
    if (bk.user_id !== me.id && !staff) return err('Not authorised.');
    const [[s], [cl], [set], [cu]] = await c.db.reads([
      c.db.sql('select * from sessions where id = ?', bk.session_id),
      c.db.sql('select c.name from classes c join sessions s on s.cls = c.id where s.id = ?', bk.session_id),
      c.db.sql('select cancel_hours from settings where id = 1'),
      c.db.sql('select first, last from profiles where id = ?', bk.user_id),
    ]);
    sessionId = s.id;
    if (bk.status === 'cancelled') return err('Already cancelled.');
    const was = bk.status as string;
    if (was === 'waitlisted' || was === 'offered') {
      await c.db.write(updateGuarded(c, 'bookings', bk, { status: 'cancelled', cancelled_at: nowIso(c.now) }));
      return ok({ waitlist: true, freed: was === 'offered' });
    }
    const start = sessionStart(s);
    if (!staff && (was !== 'confirmed' || start < c.now)) return err('This booking can no longer be cancelled.');
    const late = (start - c.now) / 3_600_000 < set.cancel_hours;
    const restore = !late || (staff && !!a.p_override);
    const stmts: Stmt[] = updateGuarded(c, 'bookings', bk, { status: 'cancelled', cancelled_at: nowIso(c.now), late: late && !restore ? 1 : 0 });
    if (restore && bk.pass_id) stmts.push(c.db.sql('insert into ledger (id, pass_id, delta, reason, booking_id, at, by) values (?, ?, 1, ?, ?, ?, ?)',
      uuid(), bk.pass_id, `Credit returned — cancelled ${cl.name}`, bk.id, nowIso(c.now), bk.user_id !== me.id ? me.id : null));
    if (restore && bk.payment_id) stmts.push(c.db.sql(`update payments set status = 'refunded', refunded_at = ?, ver = ? where id = ? and status = 'succeeded'`, nowIso(c.now), uuid(), bk.payment_id));
    const tail = !restore ? 'This was inside the notice period, so no credit or refund applies.'
      : bk.pass_id ? 'Your credit has been returned.' : bk.payment_id ? 'Your refund is on its way (test mode).' : '';
    stmts.push(notifyStmt(c, bk.user_id, `Booking cancelled: ${cl.name}, ${fmtD(s.date)}. ${tail}`));
    if (bk.user_id !== me.id) stmts.push(auditStmt(c, `Cancelled ${cu.first} ${cu.last}’s booking for ${cl.name} ${fmtD(s.date)}${a.p_override ? ' (override: credit/refund restored)' : ''}`));
    await c.db.write(stmts);
    return ok({ late, restore, freed: true });
  }, r => (r === 'duplicate' ? err('Already cancelled.') : null));
  if (out.freed) await promote(c, sessionId);
  delete out.freed;
  return out;
}

export async function buyPass(c: Ctx, a: { p_product: string; p_card?: string }): Promise<Result> {
  const me = activeMe(c);
  if (!me) return err('Please sign in to buy a pass.');
  const pr = await c.db.one('select * from products where id = ?', a.p_product);
  if (!pr || !pr.on_sale) return err('This pass isn’t currently on sale.');
  const pay = testPayment(c, { user: me.id, amount: pr.price, kind: 'Pass', label: pr.name, card: a.p_card ?? 'ok', product: pr.id });
  if (pay.status === 'failed') {
    await c.db.write([pay.stmt]);
    return err(`${DECLINED} No pass was created and you have not been charged.`);
  }
  const passId = uuid();
  await c.db.write([
    pay.stmt,
    c.db.sql('insert into passes (id, user_id, product, purchased, expires, total, payment_id) values (?, ?, ?, ?, ?, ?, ?)',
      passId, me.id, pr.id, nowIso(c.now), nowIso(c.now + pr.weeks * 7 * 86_400_000), pr.credits, pay.id),
    c.db.sql('insert into ledger (id, pass_id, delta, reason, at) values (?, ?, ?, ?, ?)', uuid(), passId, pr.credits, `Purchased ${pr.name}`, nowIso(c.now)),
    notifyStmt(c, me.id, `Payment received: ${gbp(pr.price)} for ${pr.name} (test mode). ${pr.credits} credits added.`),
  ]);
  return ok({ pass_id: passId });
}

/** The price now: the early-bird price until the end of its day, otherwise the full price. */
export const eventPrice = (e: Row, now: number): number | null =>
  e.price == null ? null : e.early != null && e.early_until && now < londonMs(e.early_until, '23:59') ? e.early : e.price;

export async function bookEvent(c: Ctx, a: { p_event: string; p_card?: string }): Promise<Result> {
  const me = activeMe(c);
  if (!me) return err('Please sign in to book.');
  return retrying(async () => {
    const [[e], [mine], [taken]] = await c.db.reads([
      c.db.sql('select * from events where id = ?', a.p_event),
      c.db.sql(`select id from event_bookings where event_id = ? and user_id = ? and status = 'confirmed'`, a.p_event, me.id),
      c.db.sql(`select count(*) n from event_bookings where event_id = ? and status = 'confirmed'`, a.p_event),
    ]);
    if (!e || !e.published || e.kind !== 'book') return err('This event isn’t available.');
    if (mine) return err('You already have a place at this event.');
    if (e.deadline && c.now > londonMs(e.deadline, '23:59')) return err('Bookings for this event have closed.');
    if (e.cap != null && taken.n >= e.cap) return err('Sorry — this event is now full.');
    const price = eventPrice(e, c.now) ?? 0;
    const stmts: Stmt[] = [];
    let payId: string | null = null;
    if (price > 0) {
      const pay = testPayment(c, { user: me.id, amount: price, kind: 'Event', label: e.name, card: a.p_card ?? 'ok' });
      if (pay.status === 'failed') {
        await c.db.write([pay.stmt]);
        return err(`${DECLINED} No place was booked and you have not been charged.`);
      }
      stmts.push(pay.stmt);
      payId = pay.id;
    }
    stmts.push(c.db.sql('insert into event_bookings (id, user_id, event_id, payment_id, amount, created) values (?, ?, ?, ?, ?, ?)', uuid(), me.id, e.id, payId, price, nowIso(c.now)));
    stmts.push(notifyStmt(c, me.id, `Event booked: ${e.name}, ${e.date ? fmtD(e.date) : ''}.`));
    await c.db.write(stmts);
    return ok();
  }, r => (r === 'event-full' ? err('Sorry — this event is now full.') : r === 'duplicate' ? err('You already have a place at this event.') : null));
}

export async function requestService(c: Ctx, a: { p_service: string; p_date: string | null; p_slot: string; p_msg?: string }): Promise<Result> {
  const me = activeMe(c);
  if (!me) return err('Please sign in to send a request.');
  const sv = await c.db.one('select * from services where id = ?', a.p_service);
  if (!sv) return err('Service not found.');
  if (!a.p_date || !/^\d{4}-\d{2}-\d{2}$/.test(a.p_date) || a.p_date <= londonDate(new Date(c.now)) || !['Morning', 'Afternoon', 'Evening'].includes(a.p_slot))
    return err('Please choose a preferred date and time of day.');
  await c.db.write([
    c.db.sql('insert into requests (id, user_id, service, date, slot, msg, created) values (?, ?, ?, ?, ?, ?, ?)', uuid(), me.id, sv.id, a.p_date, a.p_slot, (a.p_msg ?? '').trim().slice(0, 1000), nowIso(c.now)),
    notifyStmt(c, me.id, `Request received for ${sv.name}. This isn’t confirmed yet — ${sv.practitioner} will be in touch.`),
  ]);
  return ok();
}

export async function enquireEvent(c: Ctx, a: { p_event: string; p_msg?: string }): Promise<Result> {
  const me = activeMe(c);
  if (!me) return err('Please sign in to send an enquiry.');
  const e = await c.db.one('select * from events where id = ? and published = 1', a.p_event);
  if (!e) return err('This event isn’t available.');
  const msg = (a.p_msg ?? '').trim();
  if (!msg) return err('Please add a short message.');
  await c.db.write([
    c.db.sql(`insert into requests (id, user_id, service, enquiry, date, slot, msg, created) values (?, ?, 'enquiry', ?, ?, 'Enquiry', ?, ?)`, uuid(), me.id, e.name, londonDate(new Date(c.now)), msg.slice(0, 1000), nowIso(c.now)),
    notifyStmt(c, me.id, `Thanks — your ${e.name} enquiry has been sent.`),
  ]);
  return ok();
}

export async function updateMyPrefs(c: Ctx, a: { p_reminders: boolean; p_marketing: boolean }): Promise<Result> {
  if (!c.me) return err('Please sign in.');
  await c.db.write([c.db.sql('update profiles set reminders = ?, marketing = ? where id = ?', !!a.p_reminders, !!a.p_marketing, c.me.id)]);
  return ok();
}

export async function markNotificationsRead(c: Ctx): Promise<Result> {
  if (!c.me) return err('Please sign in.');
  await c.db.write([c.db.sql('update notifications set read = 1 where user_id = ? and read = 0', c.me.id)]);
  return ok();
}

export async function requestAccountDeletion(c: Ctx): Promise<Result> {
  if (!c.me) return err('Please sign in.');
  await c.db.write([
    c.db.sql('insert or ignore into delete_requests (user_id, at) values (?, ?)', c.me.id, nowIso(c.now)),
    auditStmt(c, 'Account deletion requested'),
  ]);
  return ok();
}

export const customerActions: Record<string, (c: Ctx, a: any) => Promise<Result>> = {
  book_class: bookClass,
  join_waitlist: joinWaitlist,
  cancel_booking: cancelBooking,
  buy_pass: buyPass,
  book_event: bookEvent,
  request_service: requestService,
  enquire_event: enquireEvent,
  update_my_prefs: updateMyPrefs,
  mark_notifications_read: markNotificationsRead,
  request_account_deletion: requestAccountDeletion,
};

