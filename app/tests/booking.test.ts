// The booking rules, ported from the Postgres functions, against the real D1 schema.
import { beforeEach, describe, expect, it } from 'vitest';
import { browser, testEnv } from './helpers/app';

type Env = ReturnType<typeof testEnv>;
let env: Env;
const q = (sql: string, ...args: unknown[]) => env.DB.prepare(sql).bind(...args).all().then(r => r.results as any[]);

/** A future session on a pass-friendly class, with `cap` places and nobody booked. */
async function emptySession(cap = 2, hoursAhead = 48, cls = 'hatha') {
  const start = new Date(Date.now() + hoursAhead * 3_600_000);
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London' }).format(start);
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(start);
  const id = crypto.randomUUID();
  await env.DB.prepare(`insert into sessions (id, cls, date, start_time, dur, cap, ins, format) values (?, ?, ?, ?, 60, ?, 'son', 'In studio')`).bind(id, cls, date, time, cap).run();
  return id;
}
const meId = async (b: ReturnType<typeof browser>) => (await b.snap()).me.id as string;

beforeEach(async () => {
  env = testEnv();
  await browser(env).snap(); // seeds the demo
});

describe('booking a class', () => {
  it('books by card, records the payment, and refuses a second booking', async () => {
    const b = browser(env); await b.signIn('new@example.com');
    const sid = await emptySession(5);
    const r = await b.rpc('book_class', { p_session: sid, p_method: 'card', p_card: 'ok' });
    expect(r.ok).toBe(true);
    const again = await b.rpc('book_class', { p_session: sid, p_method: 'card', p_card: 'ok' });
    expect(again).toMatchObject({ err: 'You already have a place on this class.', dup: true });
    const pays = await q('select * from payments where booking_id = ?', r.booking_id);
    expect(pays).toHaveLength(1);
    expect(pays[0]).toMatchObject({ status: 'succeeded', amount: 900, kind: 'Class' });
  });

  it('a declined card makes no booking but keeps the failed payment', async () => {
    const b = browser(env); await b.signIn('new@example.com');
    const sid = await emptySession(5);
    const r = await b.rpc('book_class', { p_session: sid, p_method: 'card', p_card: 'fail' });
    expect(r.err).toMatch(/declined/);
    expect(await q('select * from bookings where session_id = ?', sid)).toHaveLength(0);
    expect(await q(`select * from payments where status = 'failed' and label like 'Hatha%'`)).toHaveLength(1);
  });

  it('guests and deactivated accounts cannot book', async () => {
    const sid = await emptySession(5);
    expect((await browser(env).rpc('book_class', { p_session: sid, p_method: 'card' })).err).toBe('Please sign in to book.');
    const b = browser(env); await b.signIn('gone@example.com');
    await env.DB.prepare(`update profiles set active = 0 where email = 'gone@example.com'`).run();
    expect((await b.rpc('book_class', { p_session: sid, p_method: 'card' })).err).toBe('This account has been deactivated. Please contact the studio.');
  });

  it('two people racing for the last place: exactly one gets it', async () => {
    const sid = await emptySession(1);
    const people = await Promise.all(['a@example.com', 'b@example.com', 'c@example.com', 'd@example.com'].map(async e => { const b = browser(env); await b.signIn(e); return b; }));
    const results = await Promise.all(people.map(p => p.rpc('book_class', { p_session: sid, p_method: 'card', p_card: 'ok' })));
    expect(results.filter(r => r.ok)).toHaveLength(1);
    expect(results.filter(r => r.full)).toHaveLength(3);
    expect(await q(`select * from bookings where session_id = ? and status = 'confirmed'`, sid)).toHaveLength(1);
    // The losers were not charged.
    expect(await q(`select * from payments where label like 'Hatha%' and at > ?`, new Date(Date.now() - 60_000).toISOString())).toHaveLength(1);
  });

  it('the database itself refuses a booking over capacity', async () => {
    const sid = await emptySession(1);
    const [u1, u2] = await q(`select id from profiles where role = 'customer' limit 2`);
    const ins = (u: string) => env.DB.prepare(`insert into bookings (id, user_id, session_id, status, created) values (?, ?, ?, 'confirmed', ?)`).bind(crypto.randomUUID(), u, sid, new Date().toISOString()).run();
    await ins(u1.id);
    await expect(ins(u2.id)).rejects.toThrow(/session-full/);
  });

  it('refuses started and cancelled sessions', async () => {
    const b = browser(env); await b.signIn('new@example.com');
    const past = await emptySession(5, -1);
    expect((await b.rpc('book_class', { p_session: past, p_method: 'card' })).err).toBe('This class has already started.');
    const sid = await emptySession(5);
    await env.DB.prepare(`update sessions set status = 'cancelled' where id = ?`).bind(sid).run();
    expect((await b.rpc('book_class', { p_session: sid, p_method: 'card' })).err).toBe('This session has been cancelled.');
  });
});

describe('passes and credits', () => {
  it('buying a pass adds its credits; booking with it uses one; an early cancel gives it back once', async () => {
    const b = browser(env); await b.signIn('pass@example.com');
    const bought = await b.rpc('buy_pass', { p_product: 'p5', p_card: 'ok' });
    expect(bought.ok).toBe(true);
    const bal = async () => (await q('select coalesce(sum(delta), 0) n from ledger where pass_id = ?', bought.pass_id))[0].n;
    expect(await bal()).toBe(5);
    const sid = await emptySession(5, 48);
    const bk = await b.rpc('book_class', { p_session: sid, p_method: 'pass', p_pass: bought.pass_id });
    expect(bk.ok).toBe(true);
    expect(await bal()).toBe(4);
    const [c1, c2] = await Promise.all([b.rpc('cancel_booking', { p_booking: bk.booking_id }), b.rpc('cancel_booking', { p_booking: bk.booking_id })]);
    expect([c1, c2].filter(r => r.ok)).toHaveLength(1);
    expect(await bal()).toBe(5);
  });

  it('a late cancel keeps the credit, unless staff override', async () => {
    const b = browser(env); await b.signIn('late@example.com');
    const pass = (await b.rpc('buy_pass', { p_product: 'p5' })).pass_id;
    const sid = await emptySession(5, 2); // inside the 6-hour notice
    const bk = await b.rpc('book_class', { p_session: sid, p_method: 'pass', p_pass: pass });
    const c = await b.rpc('cancel_booking', { p_booking: bk.booking_id });
    expect(c).toMatchObject({ ok: true, late: true, restore: false });
    expect((await q('select sum(delta) n from ledger where pass_id = ?', pass))[0].n).toBe(4);

    const sid2 = await emptySession(5, 2);
    const bk2 = await b.rpc('book_class', { p_session: sid2, p_method: 'pass', p_pass: pass });
    const s = browser(env); await s.studio();
    const o = await s.staff('cancel_booking', { p_booking: bk2.booking_id, p_override: true });
    expect(o).toMatchObject({ ok: true, late: true, restore: true });
    expect((await q('select sum(delta) n from ledger where pass_id = ?', pass))[0].n).toBe(4);
    expect((await q(`select * from audit where action like 'Cancelled %override%'`)).length).toBe(1);
  });

  it('kids passes only cover the kids category, and adult passes skip classes not on passes', async () => {
    const b = browser(env); await b.signIn('kid@example.com');
    const kids = (await b.rpc('buy_pass', { p_product: 'pkids' })).pass_id;
    const adult = (await b.rpc('buy_pass', { p_product: 'p5' })).pass_id;
    expect((await b.rpc('book_class', { p_session: await emptySession(5, 48, 'hatha'), p_method: 'pass', p_pass: kids })).err).toBe('This pass can’t be used for this class.');
    expect((await b.rpc('book_class', { p_session: await emptySession(5, 48, 'preg'), p_method: 'pass', p_pass: adult })).err).toBe('This pass can’t be used for this class.');
    expect((await b.rpc('book_class', { p_session: await emptySession(5, 48, 'kids'), p_method: 'pass', p_pass: kids })).ok).toBe(true);
  });

  it('someone else’s pass cannot be used, and the ledger cannot go below zero', async () => {
    const a = browser(env); await a.signIn('a@example.com');
    const pass = (await a.rpc('buy_pass', { p_product: 'p5' })).pass_id;
    const b = browser(env); await b.signIn('b@example.com');
    expect((await b.rpc('book_class', { p_session: await emptySession(5), p_method: 'pass', p_pass: pass })).err).toBe('Pass not found.');
    await expect(env.DB.prepare(`insert into ledger (id, pass_id, delta, reason, at) values (?, ?, -6, 'x', ?)`).bind(crypto.randomUUID(), pass, new Date().toISOString()).run()).rejects.toThrow(/no-credits/);
    const s = browser(env); await s.studio();
    expect((await s.staff('adjust_credits', { p_pass: pass, p_delta: -6, p_reason: 'test' })).err).toBe('Balance can’t go below zero.');
    expect((await s.staff('adjust_credits', { p_pass: pass, p_delta: -2, p_reason: 'test' })).ok).toBe(true);
  });
});

describe('waitlist', () => {
  it('a freed place is offered to the first in line, who can claim it', async () => {
    const sid = await emptySession(1);
    const a = browser(env); await a.signIn('a@example.com');
    const w1 = browser(env); await w1.signIn('w1@example.com');
    const w2 = browser(env); await w2.signIn('w2@example.com');
    const bk = await a.rpc('book_class', { p_session: sid, p_method: 'card' });
    expect(await w1.rpc('join_waitlist', { p_session: sid })).toMatchObject({ ok: true, pos: 1 });
    expect(await w2.rpc('join_waitlist', { p_session: sid })).toMatchObject({ ok: true, pos: 2 });
    expect((await w2.snap()).db.waitPos).toEqual(expect.objectContaining({}));
    await a.rpc('cancel_booking', { p_booking: bk.booking_id });
    const rows = await q('select u.email, b.status, b.offer_until from bookings b join profiles u on u.id = b.user_id where session_id = ? order by created', sid);
    expect(rows.map(r => [r.email, r.status])).toEqual([['a@example.com', 'cancelled'], ['w1@example.com', 'offered'], ['w2@example.com', 'waitlisted']]);
    // w2 can't jump the queue: the offered place is held.
    expect((await w2.rpc('book_class', { p_session: sid, p_method: 'card' })).full).toBe(true);
    expect((await w1.rpc('book_class', { p_session: sid, p_method: 'card' })).ok).toBe(true);
    const n = (await w1.snap()).db.notifs.map((x: any) => x.text).join('\n');
    expect(n).toMatch(/A place has opened on Hatha Yoga/);
  });

  it('an offer that runs out passes to the next person (the scheduled job)', async () => {
    const sid = await emptySession(1);
    const a = browser(env); await a.signIn('a@example.com');
    const w1 = browser(env); await w1.signIn('w1@example.com');
    const w2 = browser(env); await w2.signIn('w2@example.com');
    const bk = await a.rpc('book_class', { p_session: sid, p_method: 'card' });
    await w1.rpc('join_waitlist', { p_session: sid });
    await w2.rpc('join_waitlist', { p_session: sid });
    await a.rpc('cancel_booking', { p_booking: bk.booking_id });
    await env.DB.prepare(`update bookings set offer_until = ? where status = 'offered'`).bind(new Date(Date.now() - 60_000).toISOString()).run();
    const { default: worker } = await import('../worker/index');
    const waits: Promise<unknown>[] = [];
    await worker.scheduled({} as ScheduledController, env as any, { waitUntil: (p: Promise<unknown>) => waits.push(p) } as any);
    await Promise.all(waits);
    const rows = await q('select u.email, b.status from bookings b join profiles u on u.id = b.user_id where session_id = ? order by created', sid);
    expect(rows.map(r => r.status)).toEqual(['cancelled', 'cancelled', 'offered']);
    expect((await w1.rpc('book_class', { p_session: sid, p_method: 'card' })).ok).not.toBe(true);
  });

  it('refuses a closed waitlist and a second join', async () => {
    const sid = await emptySession(1);
    const w = browser(env); await w.signIn('w@example.com');
    await env.DB.prepare('update sessions set waitlist = 0 where id = ?').bind(sid).run();
    expect((await w.rpc('join_waitlist', { p_session: sid })).err).toBe('The waitlist isn’t open for this session.');
    await env.DB.prepare('update sessions set waitlist = 1 where id = ?').bind(sid).run();
    const fill = browser(env); await fill.signIn('f@example.com'); await fill.rpc('book_class', { p_session: sid, p_method: 'card' });
    expect((await w.rpc('join_waitlist', { p_session: sid })).ok).toBe(true);
    expect((await w.rpc('join_waitlist', { p_session: sid })).err).toBe('You’re already on this class or its waitlist.');
  });
});

describe('events', () => {
  it('books an event at the early-bird price, once, and stops at capacity', async () => {
    await env.DB.prepare(`update events set cap = 7 where id = 'e-bath'`).run(); // 6 already booked in the demo
    const a = browser(env); await a.signIn('a@example.com');
    const b = browser(env); await b.signIn('b@example.com');
    const [ra, rb] = await Promise.all([a.rpc('book_event', { p_event: 'e-bath' }), b.rpc('book_event', { p_event: 'e-bath' })]);
    expect([ra, rb].filter(r => r.ok)).toHaveLength(1);
    expect([ra, rb].find(r => r.err)!.err).toBe('Sorry — this event is now full.');
    const winner = ra.ok ? a : b;
    expect((await winner.rpc('book_event', { p_event: 'e-bath' })).err).toBe('You already have a place at this event.');
    expect((await q(`select amount from event_bookings eb join profiles u on u.id = eb.user_id where u.email in ('a@example.com', 'b@example.com')`))[0].amount).toBe(1500);
  });
});
