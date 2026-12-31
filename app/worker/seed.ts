// Starting content and demo data. Each client's own values are in clients/<id>/seed.ts; this file
// turns them into rows. The demo is rebuilt around today: three weeks back to two weeks ahead.

import client from '@client/seed';
import { Db, nowIso, uuid, type Stmt } from './db';
import { zoomLink } from './engine/staff';
import { addDays, dow, fmtD, londonDate, londonMs } from './time';

type Rows = { cols: string[]; rows: unknown[][] };
export interface ClientSeed {
  settings: { cancel_hours: number; offer_hours: number; reminders: boolean; kids_category: string | null; business_name: string };
  instructors: Rows; classes: Rows; products: Rows; services: Rows;
  events: { id: string; name: string; sub: string | null; img: string; in: number | null; start_time: string | null; finish_time: string | null; host: string; venue: string;
    price: number | null; early: number | null; earlyIn: number | null; cap: number | null; deadlineIn: number | null; kind: 'book' | 'enquire'; descr: string; info: string }[];
  week: [number, string, string, number][];
  demo: {
    staff: [string, string, string, 'owner' | 'admin', number][];
    customer: [string, string, string, number];
    others: [string, string, number][];
    emma: { pass: string; pastPassClass: string; nextPassClasses: string[]; cardClass: string; refundedClass: string; waitlistClass: string };
    bigPass: string; eventWithBookings: string;
    requests: [string, number, string, string, number][];
  };
}
const seed = client as ClientSeed;

const DAY = 86_400_000, HOUR = 3_600_000;
/** A steady number from a string, so the demo looks the same each time. */
const hash = (s: string) => { let h = 2166136261; for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0; return h; };
const ref = (s: string) => 'pi_test_' + hash(s).toString(16).toUpperCase().padStart(8, '0') + hash(s + '#').toString(16).toUpperCase().slice(0, 6);

/** Writes in chunks: a D1 batch is one query, and a request may only make so many. */
async function writeAll(db: Db, stmts: Stmt[]) { for (let i = 0; i < stmts.length; i += 100) await db.write(stmts.slice(i, i + 100)); }

function upsert(db: Db, table: string, r: Rows): Stmt[] {
  const set = r.cols.filter(c => c !== 'id').map(c => `${c} = excluded.${c}`).join(', ');
  return r.rows.map(row => db.sql(`insert into ${table} (${r.cols.join(', ')}) values (${r.cols.map(() => '?').join(', ')}) on conflict (id) do update set ${set}`, ...row));
}

/** The client's classes, instructors, passes, services and settings. Safe to run again. */
export function referenceStmts(db: Db): Stmt[] {
  const s = seed.settings;
  return [
    ...upsert(db, 'instructors', seed.instructors), ...upsert(db, 'classes', seed.classes), ...upsert(db, 'products', seed.products), ...upsert(db, 'services', seed.services),
    db.sql('update instructors set active = 1'), db.sql('update classes set active = 1'), db.sql('update products set on_sale = 1'),
    db.sql('update settings set cancel_hours = ?, offer_hours = ?, reminders = ?, kids_category = ?, business_name = ? where id = 1', s.cancel_hours, s.offer_hours, s.reminders, s.kids_category, s.business_name),
  ];
}

/** Replaces all bookings, passes, payments, requests and notifications with a fresh demo set. The audit log is kept. */
export async function seedDemo(db: Db, now = Date.now()) {
  const today = londonDate(new Date(now)), at = (ms: number) => nowIso(ms), D = seed.demo;
  await writeAll(db, [
    ...referenceStmts(db),
    ...['reminders_sent', 'email_queue', 'closures', 'ledger', 'bookings', 'event_bookings', 'passes', 'payments', 'requests', 'notifications', 'delete_requests', 'customer_notes', 'session_links', 'sessions', 'events'].map(t => db.sql(`delete from ${t}`)),
    db.sql(`delete from sign_ins where kind in ('code', 'try')`),
  ]);

  // People
  const person = (email: string, first: string, last: string, role: string, daysAgo: number) =>
    db.sql(`insert into profiles (id, first, last, email, role, active, reminders, marketing, demo, joined) values (?, ?, ?, ?, ?, 1, 1, 0, 1, ?)
            on conflict (email) do update set first = excluded.first, last = excluded.last, role = excluded.role, active = 1, demo = 1, joined = excluded.joined, reminders = 1, marketing = 0`,
      uuid(), first, last, email, role, at(now - daysAgo * DAY));
  const [ce, cf, cl, cd] = D.customer;
  await writeAll(db, [
    person(ce, cf, cl, 'customer', cd),
    ...D.staff.map(([e, f, l, r, d]) => person(e, f, l, r, d)),
    ...D.others.map(([f, l, d]) => person(`${f.toLowerCase()}@demo.test`, f, l, 'customer', d)),
  ]);
  const ids = Object.fromEntries((await db.all<{ id: string; email: string }>('select id, email from profiles where demo = 1')).map(r => [r.email, r.id]));
  const emma = ids[ce], oth = D.others.map(([f]) => ids[`${f.toLowerCase()}@demo.test`]);

  // Events and the timetable
  const classes = Object.fromEntries((await db.all('select * from classes')).map(c => [c.id, c]));
  const stmts: Stmt[] = seed.events.map(e => db.sql(
    'insert into events (id, name, sub, img, date, start_time, finish_time, host, venue, price, early, early_until, cap, deadline, published, kind, descr, info) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)',
    e.id, e.name, e.sub, e.img, e.in == null ? null : addDays(today, e.in), e.start_time, e.finish_time, e.host, e.venue, e.price, e.early,
    e.earlyIn == null ? null : addDays(today, e.earlyIn), e.cap, e.deadlineIn == null ? null : addDays(today, e.deadlineIn), e.kind, e.descr, e.info));
  const sessions: { id: string; cls: string; date: string; start_time: string; cap: number; start: number }[] = [];
  for (let off = -21; off <= 13; off++) {
    const d = addDays(today, off);
    for (const [wd, t, cid, cap] of seed.week) {
      const c = classes[cid];
      if (wd !== dow(d) || !c) continue;
      const id = uuid();
      sessions.push({ id, cls: cid, date: d, start_time: t, cap, start: londonMs(d, t) });
      stmts.push(db.sql('insert into sessions (id, cls, date, start_time, dur, cap, ins, format) values (?, ?, ?, ?, ?, ?, ?, ?)', id, cid, d, t, c.dur, cap, c.ins, c.format));
      if (c.format !== 'In studio') stmts.push(db.sql('insert into session_links (session_id, link) values (?, ?)', id, zoomLink(d + t)));
    }
  }
  sessions.sort((a, b) => a.start - b.start);
  const nextOf = (pred: (s: typeof sessions[number]) => boolean) => sessions.find(pred);
  const lastOf = (pred: (s: typeof sessions[number]) => boolean) => [...sessions].reverse().find(pred);
  const pregNext = nextOf(s => s.cls === D.emma.waitlistClass && s.start > now);

  // Other customers' bookings, steady per session.
  const pay = (id: string, user: string, refSeed: string, amount: number, kind: string, label: string, ms: number, status = 'succeeded', o: { booking?: string | null; product?: string | null; refundedAt?: number | null } = {}) =>
    db.sql('insert into payments (id, user_id, ref, amount, kind, label, at, status, booking_id, product_id, refunded_at, ver) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, user, ref(refSeed), amount, kind, label, at(ms), status, o.booking ?? null, o.product ?? null, o.refundedAt == null ? null : at(o.refundedAt), uuid());
  const booking = (o: { user: string; session: string; status: string; method?: string | null; pass?: string | null; payment?: string | null; amount?: number; created: number; cancelledAt?: number | null }) => {
    const id = uuid();
    stmts.push(db.sql('insert into bookings (id, user_id, session_id, status, method, pass_id, payment_id, amount, created, cancelled_at, ver) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
      id, o.user, o.session, o.status, o.method ?? null, o.pass ?? null, o.payment ?? null, o.amount ?? 0, at(o.created), o.cancelledAt == null ? null : at(o.cancelledAt), uuid()));
    return id;
  };
  for (const s of sessions) {
    const c = classes[s.cls], past = s.start < now, h = hash(s.id + s.date + s.start_time);
    const n = s === pregNext ? s.cap : h % Math.max(1, s.cap - 3);
    for (let k = 0; k < Math.min(n, oth.length); k++) {
      const u = oth[(h + k) % oth.length], made = Math.min(s.start - (2 + (k % 3)) * DAY, now - HOUR);
      const cancelled = !past && hash(`${s.id}x${k}`) % 11 === 0;
      const status = cancelled ? 'cancelled' : !past ? 'confirmed' : hash(`${s.id}${k}`) % 9 === 0 ? 'noshow' : 'attended';
      const pid = uuid();
      const bid = booking({ user: u, session: s.id, status, method: 'card', payment: pid, amount: c.price, created: made, cancelledAt: cancelled ? now - DAY : null });
      stmts.splice(stmts.length - 1, 0, pay(pid, u, s.id + k, c.price, 'Class', `${c.name} · ${fmtD(s.date)}`, made, cancelled ? 'refunded' : 'succeeded', { booking: bid, refundedAt: cancelled ? now - DAY : null }));
    }
  }

  const products = Object.fromEntries((await db.all('select * from products')).map(p => [p.id, p]));
  const big = products[D.bigPass];
  for (let i = 0; i < 3 && big; i++) stmts.push(pay(uuid(), oth[i], 'pass' + i, big.price, 'Pass', big.name, now - (4 + i * 6) * DAY, 'succeeded', { product: big.id }));
  stmts.push(pay(uuid(), oth[3], 'declined', 900, 'Class', `${classes.vin?.name ?? 'Class'} · card declined`, now - 2 * DAY, 'failed'));

  // Emma: a part-used pass, an expired one, and a mix of bookings.
  const p5 = products[D.emma.pass];
  if (p5) {
    const payId = uuid(), live = uuid(), old = uuid();
    stmts.push(pay(payId, emma, 'emma-pass', p5.price, 'Pass', p5.name, now - 10 * DAY, 'succeeded', { product: p5.id }));
    stmts.push(db.sql('insert into passes (id, user_id, product, purchased, expires, total, payment_id) values (?, ?, ?, ?, ?, ?, ?)', live, emma, p5.id, at(now - 10 * DAY), at(now + 46 * DAY), p5.credits, payId));
    stmts.push(db.sql('insert into passes (id, user_id, product, purchased, expires, total) values (?, ?, ?, ?, ?, ?)', old, emma, p5.id, at(now - 120 * DAY), at(now - 64 * DAY), p5.credits));
    const led = (pass: string, delta: number, reason: string, ms: number, bk: string | null = null) =>
      db.sql('insert into ledger (id, pass_id, delta, reason, booking_id, at) values (?, ?, ?, ?, ?, ?)', uuid(), pass, delta, reason, bk, at(ms));
    stmts.push(led(old, p5.credits, `Purchased ${p5.name}`, now - 120 * DAY));
    for (let k = 1; k <= p5.credits; k++) stmts.push(led(old, -1, `${classes[D.emma.pastPassClass]?.name ?? 'Class'} booked`, now - 120 * DAY + k * 7 * DAY));
    stmts.push(led(live, p5.credits, `Purchased ${p5.name}`, now - 10 * DAY));
    const past = lastOf(s => s.cls === D.emma.pastPassClass && s.start < now);
    if (past) {
      const bid = booking({ user: emma, session: past.id, status: 'attended', method: 'pass', pass: live, created: past.start - 2 * DAY });
      stmts.push(led(live, -1, `${classes[past.cls].name} · ${fmtD(past.date)}`, past.start - 2 * DAY, bid));
    }
    const next = nextOf(s => D.emma.nextPassClasses.includes(s.cls) && s.start > now + 20 * HOUR && s !== pregNext);
    if (next) {
      const bid = booking({ user: emma, session: next.id, status: 'confirmed', method: 'pass', pass: live, created: now - 3 * DAY });
      stmts.push(led(live, -1, `${classes[next.cls].name} · ${fmtD(next.date)}`, now - 3 * DAY, bid));
    }
  }
  const cardS = nextOf(s => s.cls === D.emma.cardClass && s.start > now);
  if (cardS) {
    const c = classes[cardS.cls], pid = uuid();
    const bid = booking({ user: emma, session: cardS.id, status: 'confirmed', method: 'card', payment: pid, amount: c.price, created: now - 2 * DAY });
    stmts.splice(stmts.length - 1, 0, pay(pid, emma, 'emma-card', c.price, 'Class', `${c.name} · ${fmtD(cardS.date)}`, now - 2 * DAY, 'succeeded', { booking: bid }));
  }
  const refS = lastOf(s => s.cls === D.emma.refundedClass && s.start < now);
  if (refS) {
    const c = classes[refS.cls], pid = uuid();
    const bid = booking({ user: emma, session: refS.id, status: 'cancelled', method: 'card', payment: pid, amount: c.price, created: now - 12 * DAY, cancelledAt: now - 11 * DAY });
    stmts.splice(stmts.length - 1, 0, pay(pid, emma, 'emma-refund', c.price, 'Class', `${c.name} · ${fmtD(refS.date)}`, now - 12 * DAY, 'refunded', { booking: bid, refundedAt: now - 11 * DAY }));
  }
  if (pregNext) booking({ user: emma, session: pregNext.id, status: 'waitlisted', created: now - DAY });

  const ev = seed.events.find(e => e.id === D.eventWithBookings);
  if (ev && ev.price != null) {
    const price = ev.early ?? ev.price;
    for (let i = 0; i < 6; i++) {
      const pid = uuid();
      stmts.push(pay(pid, oth[i], 'bath' + i, price, 'Event', ev.name, now - (i + 1) * DAY));
      stmts.push(db.sql('insert into event_bookings (id, user_id, event_id, payment_id, amount, created) values (?, ?, ?, ?, ?, ?)', uuid(), oth[i], ev.id, pid, price, at(now - (i + 1) * DAY)));
    }
  }
  D.requests.forEach(([svc, inDays, slot, msg, hoursAgo], i) =>
    stmts.push(db.sql('insert into requests (id, user_id, service, date, slot, msg, created) values (?, ?, ?, ?, ?, ?, ?)', uuid(), oth[i], svc, addDays(today, inDays), slot, msg, at(now - hoursAgo * HOUR))));
  const card = cardS ? classes[cardS.cls] : null;
  stmts.push(db.sql('insert into notifications (id, user_id, text, at, read) values (?, ?, ?, ?, 0)', uuid(), emma, `You’re on the waitlist for ${classes[D.emma.waitlistClass]?.name ?? 'a class'}. We’ll let you know if a place opens up.`, at(now - DAY)));
  if (card) stmts.push(db.sql('insert into notifications (id, user_id, text, at, read) values (?, ?, ?, ?, 1)', uuid(), emma, `Payment received: £${(card.price / 100).toFixed(2)} for ${card.name} (test mode).`, at(now - 2 * DAY)));
  stmts.push(db.sql(`insert into audit (id, at, actor_label, action) values (?, ?, 'System', 'Demonstration data loaded — remove before launch.')`, uuid(), at(now)));
  await writeAll(db, stmts);
}

/** A brand-new demo database fills itself on first use. */
export async function seedIfEmpty(db: Db) {
  const n = await db.one<{ n: number }>('select count(*) n from profiles');
  if (!n?.n) await seedDemo(db);
}
