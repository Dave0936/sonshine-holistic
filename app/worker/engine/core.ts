// What every booking action shares: who is acting, the clock, messages, the audit log,
// test payments, and the waitlist promotion that runs whenever a place frees up.

import { Db, nowIso, refusal, uuid, type Row, type Stmt } from '../db';
import type { Env } from '../env';
import { fmtD, fmtTs, londonMs } from '../time';

export interface Profile {
  id: string; first: string; last: string; email: string; role: 'customer' | 'admin' | 'owner';
  phone: string; active: number | boolean; reminders: number | boolean; marketing: number | boolean; demo: number | boolean; joined: string;
}

export interface Ctx {
  db: Db;
  env: Env;
  /** The signed-in person, or null for a guest. */
  me: Profile | null;
  /** True for calls from Studio Management (an owner or admin). */
  staff: boolean;
  /** Fixed for one action, so every row it writes agrees on the time. */
  now: number;
}

export type Result = { ok?: boolean; err?: string; [k: string]: unknown };
export const ok = (more: Record<string, unknown> = {}): Result => ({ ok: true, ...more });
export const err = (text: string, more: Record<string, unknown> = {}): Result => ({ err: text, ...more });

/** Raised for a call nobody signed in may make; the API answers 401/403. */
export class NotAuthorised extends Error {}

export const HOLDS = ['confirmed', 'offered', 'attended', 'noshow'];
export const ACTIVE = ['confirmed', 'waitlisted', 'offered', 'attended', 'noshow'];
export const inList = (xs: string[]) => xs.map(x => `'${x}'`).join(', ');

export const sessionStart = (s: Record<string, any>) => londonMs(s.date, s.start_time);

export const notifyStmt = (c: Ctx, userId: string, text: string): Stmt =>
  c.db.sql('insert into notifications (id, user_id, text, at, read) values (?, ?, ?, ?, 0)', uuid(), userId, text, nowIso(c.now));

export const label = (p: Profile | null) => (p ? `${p.first} ${p.last} (${p.role})` : 'System');
export const auditStmt = (c: Ctx, action: string, actor: Profile | null = c.me): Stmt =>
  c.db.sql('insert into audit (id, at, actor, actor_label, action) values (?, ?, ?, ?, ?)', uuid(), nowIso(c.now), actor?.id ?? null, label(actor), action);

/** Somebody else changed this row since we read it: stop the whole batch. */
export const guardVer = (c: Ctx, table: 'bookings' | 'payments', id: string, ver: string): Stmt =>
  c.db.sql(`insert into guard (code) select 'changed' where not exists (select 1 from ${table} where id = ? and ver = ?)`, id, ver);

/** Updates one row only if nobody has changed it since we read it (`ver`), and checks that it did. */
export function updateGuarded(c: Ctx, table: 'bookings' | 'payments', row: Row, set: Record<string, unknown>): Stmt[] {
  const ver = uuid();
  const cols = Object.keys(set);
  return [
    c.db.sql(`update ${table} set ${cols.map(k => `${k} = ?`).join(', ')}, ver = ? where id = ? and ver = ?`, ...cols.map(k => set[k]), ver, row.id, row.ver),
    guardVer(c, table, row.id, ver),
  ];
}

const testRef = () => 'pi_test_' + uuid().replace(/-/g, '').slice(0, 14).toUpperCase();

/** Test mode only: a card payment that succeeds, or fails with the decline test card. */
export function testPayment(c: Ctx, o: { user: string; amount: number; kind: 'Class' | 'Pass' | 'Event'; label: string; card: string; product?: string | null; bookingId?: string | null }) {
  const id = uuid(), status = o.card === 'fail' ? 'failed' : 'succeeded';
  const stmt = c.db.sql('insert into payments (id, user_id, ref, amount, kind, label, at, status, booking_id, product_id, ver) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    id, o.user, testRef(), o.amount, o.kind, o.label, nowIso(c.now), status, o.bookingId ?? null, o.product ?? null, uuid());
  return { id, status, amount: o.amount, stmt };
}

/** The signed-in, active person, or null. */
export const activeMe = (c: Ctx) => (c.me && c.me.active ? c.me : null);

export function requireStaff(c: Ctx): Profile {
  const me = activeMe(c);
  if (!c.staff || !me || (me.role !== 'owner' && me.role !== 'admin')) throw new NotAuthorised('Not authorised');
  return me;
}

/**
 * Runs an action, and runs it again from the start if the database says somebody else changed
 * what it read in the meantime. Each go reads afresh, so its checks see the newer state.
 */
export async function retrying(fn: () => Promise<Result>, onRefusal: (r: ReturnType<typeof refusal>) => Result | null): Promise<Result> {
  for (let go = 0; ; go++) {
    try {
      return await fn();
    } catch (e) {
      const r = refusal(e);
      if (!r) throw e;
      if (r === 'changed' && go < 3) continue;
      const out = onRefusal(r);
      if (out) return out;
      if (go < 3) continue;
      return err('Something changed while you were doing that — please try again.');
    }
  }
}

/**
 * Offers freed places on a session to its waitlist, in joining order. Offers that have run out
 * lapse first. The capacity trigger stops it ever offering more places than are free.
 */
export async function promote(c: Ctx, sessionId: string): Promise<void> {
  await retrying(async () => {
    const [[s], [cl], [set], rows] = await c.db.reads([
      c.db.sql('select * from sessions where id = ?', sessionId),
      c.db.sql('select c.name from classes c join sessions s on s.cls = c.id where s.id = ?', sessionId),
      c.db.sql('select offer_hours from settings where id = 1'),
      c.db.sql(`select * from bookings where session_id = ? and status in (${inList([...HOLDS, 'waitlisted'])}) order by created`, sessionId),
    ]);
    if (!s) return ok();
    const start = sessionStart(s);
    if (s.status === 'cancelled' || start < c.now) return ok();
    const stmts: Stmt[] = [];
    const lapsed = rows.filter(b => b.status === 'offered' && Date.parse(b.offer_until) < c.now);
    for (const b of lapsed) {
      stmts.push(...updateGuarded(c, 'bookings', b, { status: 'cancelled', cancelled_at: nowIso(c.now) }));
      stmts.push(notifyStmt(c, b.user_id, `Your waitlist offer for ${cl.name}, ${fmtD(s.date)} has lapsed.`));
    }
    const held = rows.filter(b => HOLDS.includes(b.status)).length - lapsed.length;
    const until = nowIso(Math.min(c.now + set.offer_hours * 3_600_000, start));
    for (const b of rows.filter(x => x.status === 'waitlisted').slice(0, Math.max(0, s.cap - held))) {
      stmts.push(...updateGuarded(c, 'bookings', b, { status: 'offered', offer_until: until }));
      stmts.push(notifyStmt(c, b.user_id, `A place has opened on ${cl.name}, ${fmtD(s.date)}. Claim it by ${fmtTs(until)}.`));
    }
    await c.db.write(stmts);
    return ok();
  }, r => (r === 'session-full' || r === 'session-cancelled' ? ok() : null));
}

/** For the scheduled job: lapse offers that have run out, and pass their places on. */
export async function lapseOffers(c: Ctx): Promise<number> {
  const due = await c.db.all<{ session_id: string }>(`select distinct session_id from bookings where status = 'offered' and offer_until < ?`, nowIso(c.now));
  for (const d of due) await promote(c, d.session_id);
  return due.length;
}
