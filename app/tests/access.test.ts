// Who can see what (what Supabase's row-level security did), and who can sign in where.
import { beforeEach, describe, expect, it } from 'vitest';
import { browser, testEnv } from './helpers/app';

let env: ReturnType<typeof testEnv>;
beforeEach(async () => { env = testEnv(); await browser(env).snap(); });

describe('what each person receives', () => {
  it('a customer sees only their own rows, and joining links only for confirmed places', async () => {
    const emma = browser(env); await emma.signIn('emma@demo.test');
    const s = await emma.snap();
    const me = s.me.id;
    expect(s.db.profiles.map((p: any) => p.id)).toEqual([me]);
    for (const k of ['bookings', 'passes', 'payments', 'eventBookings', 'requests', 'notifs']) for (const r of s.db[k]) expect(r.user_id).toBe(me);
    const myPasses = new Set(s.db.passes.map((p: any) => p.id));
    for (const l of s.db.ledger) expect(myPasses.has(l.pass_id)).toBe(true);
    expect(s.db.audit).toEqual([]);
    expect(s.db.notes).toEqual({});
    const confirmed = new Set(s.db.bookings.filter((b: any) => b.status === 'confirmed').map((b: any) => b.session_id));
    for (const sid of Object.keys(s.db.links)) expect(confirmed.has(sid)).toBe(true);
    // Still sees the whole timetable and everyone's place counts.
    expect(Object.keys(s.db.avail).length).toBe(s.db.sessions.length);
    expect(s.db.bookings[0]).not.toHaveProperty('ver');
  });

  it('a guest gets the catalogue only, and no unpublished events', async () => {
    await env.DB.prepare(`update events set published = 0 where id = 'e-morning'`).run();
    const s = await browser(env).snap();
    expect(s.db.events.map((e: any) => e.id)).not.toContain('e-morning');
    for (const k of ['profiles', 'bookings', 'passes', 'ledger', 'payments', 'eventBookings', 'requests', 'notifs', 'audit', 'deleteRequests']) expect(s.db[k]).toEqual([]);
    expect(s.db.links).toEqual({});
  });

  it('staff see everything, including notes, links, the audit log and unpublished events', async () => {
    await env.DB.prepare(`update events set published = 0 where id = 'e-morning'`).run();
    const s = browser(env); await s.studio();
    const snap = await s.studioSnap();
    expect(snap.db.profiles.length).toBeGreaterThan(5);
    expect(snap.db.events.map((e: any) => e.id)).toContain('e-morning');
    expect(snap.db.audit.length).toBeGreaterThan(0);
    expect(Object.keys(snap.db.links).length).toBeGreaterThan(0);
  });

  it('the customer side never gets staff powers, even for a staff email', async () => {
    const c = browser(env);
    expect((await c.call('/api/auth/start', { email: 'son@demo.test' })).body).toEqual({ ok: true, staff: true });
    const emma = browser(env); await emma.signIn('emma@demo.test');
    expect((await emma.rpc('cancel_session', {})).err).toBe('Unknown action.');
    expect((await emma.call('/api/studio/snapshot')).status).toBe(401);
    expect((await emma.call('/api/studio/rpc/refund_payment', { p_payment: 'x' })).status).toBe(401);
  });

  it('customers cannot cancel other people’s bookings', async () => {
    const s = browser(env); await s.studio();
    const any = (await s.studioSnap()).db.bookings.find((b: any) => b.status === 'confirmed');
    const emma = browser(env); await emma.signIn('emma@demo.test');
    if (any.user_id !== (await emma.snap()).me.id) expect((await emma.rpc('cancel_booking', { p_booking: any.id })).err).toBe('Not authorised.');
  });
});

describe('customer sign-in by emailed code', () => {
  it('a new email gives its name, gets a code, and gets an account with a welcome', async () => {
    const b = browser(env);
    expect((await b.call('/api/auth/start', { email: 'New@Example.com ' })).body).toEqual({ ok: true, needName: true });
    const r = await b.call('/api/auth/start', { email: 'new@example.com', first: 'Nia', last: 'Ross' });
    expect(r.body.demoCode).toMatch(/^\d{6}$/);
    const v = await b.call('/api/auth/verify', { email: 'new@example.com', code: r.body.demoCode });
    expect(v.body).toMatchObject({ ok: true, created: true, first: 'Nia' });
    const s = await b.snap();
    expect(s.db.profiles[0]).toMatchObject({ first: 'Nia', last: 'Ross', email: 'new@example.com', role: 'customer' });
    expect(s.db.notifs[0].text).toBe('Welcome to Sonshine Hollistic!');
    // The code works once.
    const b2 = browser(env);
    expect((await b2.call('/api/auth/verify', { email: 'new@example.com', code: r.body.demoCode })).body.err).toBeTruthy();
    // Signing out ends the session.
    await b.call('/api/auth/signout', {});
    expect((await b.snap()).me).toBeNull();
  });

  it('only the newest code works, wrong guesses run out, and the outbox never holds a code', async () => {
    const b = browser(env);
    const first = (await b.call('/api/auth/start', { email: 'emma@demo.test' })).body.demoCode;
    const second = (await b.call('/api/auth/start', { email: 'emma@demo.test' })).body.demoCode;
    if (first !== second) expect((await b.call('/api/auth/verify', { email: 'emma@demo.test', code: first })).body.err).toBeTruthy();
    for (let i = 0; i < 5; i++) await b.call('/api/auth/verify', { email: 'emma@demo.test', code: '000000' === second ? '111111' : '000000' });
    expect((await b.call('/api/auth/verify', { email: 'emma@demo.test', code: second })).body.err).toBeTruthy();
    const out = (await env.DB.prepare('select * from outbox').all()).results as any[];
    expect(out.length).toBe(2);
    for (const o of out) { expect(o.status).toBe('mocked'); expect(JSON.stringify(o)).not.toContain(second); }
  });

  it('a deactivated account cannot get a code, and is signed out', async () => {
    const b = browser(env); await b.signIn('emma@demo.test');
    const s = browser(env); await s.studio();
    const emma = (await b.snap()).me.id;
    expect((await s.staff('set_customer_active', { p_user: emma, p_active: false })).ok).toBe(true);
    expect((await b.snap()).me).toBeNull();
    expect((await browser(env).call('/api/auth/start', { email: 'emma@demo.test' })).body.err).toMatch(/deactivated/);
  });

  it('without the demo, codes go by email and are never shown', async () => {
    const live = testEnv({ DEMO_AUTH: 'false' });
    const sent: any[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = (async (url: string, init: any) => { sent.push({ url, body: JSON.parse(init.body) }); return new Response('{}', { status: 200 }); }) as any;
    try {
      const e = { ...live, RESEND_API_KEY: 're_test', EMAIL_FROM: 'Sonshine <hello@example.com>' };
      const b = browser(e);
      const r = await b.call('/api/auth/start', { email: 'x@example.com', first: 'X', last: 'Y' });
      expect(r.body).toMatchObject({ ok: true, sent: true });
      expect(r.body.demoCode).toBeUndefined();
      expect(sent[0].url).toBe('https://api.resend.com/emails');
      const code = sent[0].body.text.match(/\d{6}/)[0];
      expect((await b.call('/api/auth/verify', { email: 'x@example.com', code })).body.ok).toBe(true);
    } finally { globalThis.fetch = real; }
  });
});

describe('Studio Management sign-in', () => {
  it('the demo offers the demo staff, and refuses customers', async () => {
    const b = browser(env);
    const me = (await b.call('/api/studio-me')).body;
    expect(me.signIn).toBe('demo');
    expect(me.demoStaff.map((p: any) => p.email).sort()).toEqual(['ruth@demo.test', 'son@demo.test']);
    expect((await b.call('/api/studio-demo', { email: 'emma@demo.test' })).body.err).toBeTruthy();
    await b.studio('ruth@demo.test');
    expect((await b.call('/api/studio-me')).body.me.email).toBe('ruth@demo.test');
    // Admins can't reset the demo; owners can.
    expect((await b.staff('reset_demo')).err).toMatch(/owner/);
  });

  it('with no demo and no Access, nobody gets in', async () => {
    const e = testEnv({ DEMO_AUTH: 'false' });
    const b = browser(e);
    expect((await b.call('/api/studio-me')).body.signIn).toBe('none');
    expect((await b.call('/api/studio-demo', { email: 'son@demo.test' })).body.err).toBeTruthy();
    expect((await b.call('/api/studio/snapshot')).status).toBe(401);
  });

  it('with Access set up, demo logins are off and a forged token is refused', async () => {
    const e = { ...env, ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com', ACCESS_AUD: 'aud' };
    const b = browser(e);
    expect((await b.call('/api/studio-me')).body.signIn).toBe('access');
    expect((await b.call('/api/studio-demo', { email: 'son@demo.test' })).body.err).toBeTruthy();
    expect((await b.call('/api/studio/snapshot', undefined, { 'cf-access-jwt-assertion': 'a.b.c' })).status).toBe(401);
  });
});
