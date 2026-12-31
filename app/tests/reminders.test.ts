// Class reminder emails, the email queue, studio closed dates and instructor cover.
import { beforeEach, describe, expect, it } from 'vitest';
import { runScheduled } from '../worker/index';
import { addDays, londonDate } from '../worker/time';
import { browser, testEnv } from './helpers/app';

let env: ReturnType<typeof testEnv>;
const q = (sql: string, ...args: unknown[]) => env.DB.prepare(sql).bind(...args).all().then(r => r.results as any[]);
const run = (sql: string, ...args: unknown[]) => env.DB.prepare(sql).bind(...args).run();
beforeEach(async () => { env = testEnv(); await browser(env).snap(); });

const HOUR = 3_600_000;
const londonTime = (ms: number) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/London', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(ms));

/** A session `hoursAhead` from now (rounded to the minute), with `ins` teaching. */
async function sessionIn(hoursAhead: number, ins = 'son', dur = 60) {
  const id = crypto.randomUUID(), at = Date.now() + hoursAhead * HOUR;
  await run(`insert into sessions (id, cls, date, start_time, dur, cap, ins, format) values (?, 'vin', ?, ?, ?, 20, ?, 'In studio')`, id, londonDate(new Date(at)), londonTime(at), dur, ins);
  return id;
}
async function sessionOn(date: string, time: string, ins = 'son') {
  const id = crypto.randomUUID();
  await run(`insert into sessions (id, cls, date, start_time, dur, cap, ins, format) values (?, 'vin', ?, ?, 60, 20, ?, 'In studio')`, id, date, time, ins);
  return id;
}
async function book(email: string, sid: string, createdHoursAgo = 48) {
  const [u] = await q('select id from profiles where email = ?', email);
  const id = crypto.randomUUID();
  await run(`insert into bookings (id, user_id, session_id, status, method, created) values (?, ?, ?, 'confirmed', 'manual', ?)`, id, u.id, sid, new Date(Date.now() - createdHoursAgo * HOUR).toISOString());
  return id;
}
const outbox = (kind: string) => q('select * from outbox where kind = ? order by created_at', kind);

describe('class reminders', () => {
  it('sends one reminder in the 24 hours before class, and never twice', async () => {
    await run('delete from bookings');
    const soon = await sessionIn(20), later = await sessionIn(40), past = await sessionIn(-2);
    const b1 = await book('emma@demo.test', soon);
    await book('fiona@demo.test', later);
    await book('gemma@demo.test', past);
    await runScheduled(env);
    expect((await q('select booking_id from reminders_sent')).map(r => r.booking_id)).toEqual([b1]);
    const sent = await outbox('reminder');
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ recipient: 'emma@demo.test', status: 'mocked' });
    expect(sent[0].subject).toMatch(/^Reminder: Vinyasa/);
    expect(await q('select * from email_queue')).toEqual([]);
    expect((await q(`select n.text from notifications n join profiles u on u.id = n.user_id where u.email = 'emma@demo.test' order by n.at desc limit 1`))[0].text).toMatch(/^Reminder:/);
    await runScheduled(env);
    expect(await outbox('reminder')).toHaveLength(1);
  });

  it('skips people who turned reminders off, who just booked, and every one when the studio turns them off', async () => {
    await run('delete from bookings');
    const sid = await sessionIn(10), soon = await sessionIn(1);
    await book('emma@demo.test', sid);
    await book('fiona@demo.test', soon, 0.5);
    await book('gemma@demo.test', sid);
    await run(`update profiles set reminders = 0 where email = 'gemma@demo.test'`);
    await run('update settings set reminders = 0');
    await runScheduled(env);
    expect(await outbox('reminder')).toHaveLength(0);
    await run('update settings set reminders = 1');
    await runScheduled(env);
    expect((await outbox('reminder')).map(r => r.recipient)).toEqual(['emma@demo.test']);
  });

  it('really emails real customers when a sender is set, and logs a failure without stopping the rest', async () => {
    const calls: string[] = [];
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async (_u: string, init: RequestInit) => {
      const to = JSON.parse(String(init.body)).to; calls.push(to);
      return new Response(to === 'bad@example.com' ? 'nope' : '{}', { status: to === 'bad@example.com' ? 422 : 200 });
    }) as typeof fetch;
    try {
      env = testEnv({ RESEND_API_KEY: 're_test', EMAIL_FROM: 'Studio <a@b.c>' });
      await browser(env).snap();
      await run('delete from bookings');
      for (const email of ['real@example.com', 'bad@example.com'])
        await run(`insert into profiles (id, first, email, joined) values (?, 'Real', ?, ?)`, crypto.randomUUID(), email, new Date().toISOString());
      const sid = await sessionIn(5);
      await book('real@example.com', sid); await book('bad@example.com', sid); await book('emma@demo.test', sid);
      await runScheduled(env);
      expect(calls.sort()).toEqual(['bad@example.com', 'real@example.com']);
      expect(Object.fromEntries((await outbox('reminder')).map(r => [r.recipient, r.status]))).toEqual({ 'real@example.com': 'sent', 'bad@example.com': 'failed', 'emma@demo.test': 'mocked' });
    } finally { globalThis.fetch = realFetch; }
  });
});

describe('studio closed dates', () => {
  it('cancels the sessions on those days, tells everyone, and stops new sessions being added', async () => {
    const s = browser(env); await s.studio();
    const from = addDays(londonDate(), 3), to = addDays(londonDate(), 4);
    const inside = await sessionOn(from, '10:00'), outside = await sessionOn(addDays(londonDate(), 5), '10:00');
    await book('emma@demo.test', inside); await book('emma@demo.test', outside);
    const r = await s.staff('add_closure', { p_start: from, p_end: to, p_reason: 'Christmas break' });
    expect(r.ok).toBe(true);
    expect(r.emails).toBeUndefined();
    expect((await q('select status from sessions where id = ?', inside))[0].status).toBe('cancelled');
    expect((await q('select status from sessions where id = ?', outside))[0].status).toBe('scheduled');
    expect((await q(`select count(*) n from sessions where date between ? and ? and status = 'scheduled'`, from, to))[0].n).toBe(0);
    await runScheduled(env);
    const mails = await q(`select * from outbox where kind = 'cancelled' and recipient = 'emma@demo.test'`);
    expect(mails.length).toBeGreaterThan(0);
    expect(mails.every(m => m.status === 'mocked')).toBe(true);
    expect(await q(`select n.text from notifications n join profiles u on u.id = n.user_id where u.email = 'emma@demo.test' and n.text like '%(Christmas break)%'`)).not.toHaveLength(0);
    expect((await s.staff('create_sessions', { p_cls: 'vin', p_date: from, p_start: '18:00', p_cap: 10, p_repeat: 1 })).err).toBe('The studio is closed that day.');
    const weekly = await s.staff('create_sessions', { p_cls: 'vin', p_date: addDays(from, -7), p_start: '18:00', p_cap: 10, p_repeat: 3 });
    expect(weekly).toMatchObject({ ok: true, count: 2, skipped: 1 });
    const snap = await browser(env).snap();
    expect(snap.db.closures).toEqual([expect.objectContaining({ start_date: from, end_date: to, reason: 'Christmas break' })]);
    expect((await s.staff('remove_closure', { p_id: snap.db.closures[0].id })).ok).toBe(true);
    expect((await s.staff('create_sessions', { p_cls: 'vin', p_date: from, p_start: '18:00', p_cap: 10, p_repeat: 1 })).ok).toBe(true);
  });

  it('refuses dates in the past, the wrong way round, or too long, and customers cannot call it', async () => {
    const s = browser(env); await s.studio();
    const today = londonDate();
    expect((await s.staff('add_closure', { p_start: addDays(today, -1), p_end: today })).err).toMatch(/today onwards/);
    expect((await s.staff('add_closure', { p_start: addDays(today, 2), p_end: addDays(today, 1) })).err).toMatch(/before the first/);
    expect((await s.staff('add_closure', { p_start: today, p_end: addDays(today, 200) })).err).toMatch(/more than/);
    const emma = browser(env); await emma.signIn('emma@demo.test');
    expect((await emma.call('/api/studio/rpc/add_closure', { p_start: today, p_end: today })).status).toBe(401);
  });
});

describe('instructor cover', () => {
  it('hands sessions to another instructor, except where they already teach, and tells the people booked', async () => {
    const s = browser(env); await s.studio();
    const [a, b] = (await q('select id from instructors where active = 1 order by sort limit 2')).map(r => r.id);
    const d = addDays(londonDate(), 20);
    const one = await sessionOn(d, '09:00', a), two = await sessionOn(d, '18:00', a);
    await sessionOn(d, '18:30', b);
    await book('emma@demo.test', one);
    const r = await s.staff('cover_instructor', { p_from: a, p_to: b, p_start: d, p_end: d });
    expect(r).toMatchObject({ ok: true, moved: 1, clashes: 1 });
    expect((await q('select ins from sessions where id = ?', one))[0].ins).toBe(b);
    expect((await q('select ins from sessions where id = ?', two))[0].ins).toBe(a);
    await runScheduled(env);
    expect(await q(`select * from outbox where kind = 'cover' and recipient = 'emma@demo.test'`)).toHaveLength(1);
  });

  it('can cancel the sessions instead, returning credits', async () => {
    const s = browser(env); await s.studio();
    const [a] = (await q('select id from instructors where active = 1 order by sort limit 1')).map(r => r.id);
    const d = addDays(londonDate(), 22);
    const one = await sessionOn(d, '09:00', a);
    await book('emma@demo.test', one);
    const r = await s.staff('cover_instructor', { p_from: a, p_to: null, p_start: d, p_end: d });
    expect(r).toMatchObject({ ok: true, moved: 1 });
    expect((await q('select status from sessions where id = ?', one))[0].status).toBe('cancelled');
    expect((await s.staff('cover_instructor', { p_from: a, p_to: null, p_start: d, p_end: d })).err).toMatch(/no upcoming sessions/);
  });
});
