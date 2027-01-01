// Studio Management actions, and a real (test-signed) Cloudflare Access token.
import { beforeEach, describe, expect, it } from 'vitest';
import { browser, testEnv } from './helpers/app';

let env: ReturnType<typeof testEnv>;
const q = (sql: string, ...args: unknown[]) => env.DB.prepare(sql).bind(...args).all().then(r => r.results as any[]);
beforeEach(async () => { env = testEnv(); await browser(env).snap(); });

async function futureSessionWithBookings() {
  const rows = await q(`select s.id, count(b.id) n from sessions s join classes c on c.id = s.cls and c.pass = 1
                        join bookings b on b.session_id = s.id and b.status = 'confirmed'
                        where s.date > date('now', '+2 day') and s.id not in (select session_id from bookings bb join profiles u on u.id = bb.user_id where u.email = 'emma@demo.test')
                        group by s.id having n >= 2 limit 1`);
  return rows[0].id as string;
}

describe('staff actions', () => {
  it('cancelling a session refunds card payments, returns credits, tells everyone and logs it', async () => {
    const s = browser(env); await s.studio();
    const emma = browser(env); await emma.signIn('emma@demo.test');
    const pass = (await emma.rpc('buy_pass', { p_product: 'p10' })).pass_id;
    const sid = await futureSessionWithBookings();
    await env.DB.prepare('update sessions set cap = cap + 1 where id = ?').bind(sid).run();
    expect((await emma.rpc('book_class', { p_session: sid, p_method: 'pass', p_pass: pass })).ok).toBe(true);
    expect((await s.staff('cancel_session', { p_session: sid })).ok).toBe(true);
    expect(await q(`select * from bookings where session_id = ? and status <> 'cancelled'`, sid)).toEqual([]);
    expect(await q(`select p.* from payments p join bookings b on b.payment_id = p.id where b.session_id = ? and p.status = 'succeeded'`, sid)).toEqual([]);
    expect((await q('select sum(delta) n from ledger where pass_id = ?', pass))[0].n).toBe(10);
    expect((await emma.snap()).db.notifs[0].text).toMatch(/has been cancelled by the studio/);
    expect((await s.staff('cancel_session', { p_session: sid })).err).toBe('This session is already cancelled.');
    expect((await q(`select * from audit where action like 'Cancelled session%'`)).length).toBe(1);
  });

  it('capacity cannot drop below the people booked, and raising it offers places to the waitlist', async () => {
    const s = browser(env); await s.studio();
    const sid = await futureSessionWithBookings();
    const [{ n }] = await q(`select count(*) n from bookings where session_id = ? and status in ('confirmed', 'offered')`, sid);
    await env.DB.prepare('update sessions set cap = ? where id = ?').bind(n, sid).run();
    expect((await s.staff('set_capacity', { p_session: sid, p_cap: n - 1 })).err).toMatch(/can’t go lower/);
    const w = browser(env); await w.signIn('w@example.com');
    expect((await w.rpc('join_waitlist', { p_session: sid })).ok).toBe(true);
    expect((await s.staff('set_capacity', { p_session: sid, p_cap: n + 1 })).ok).toBe(true);
    expect((await q(`select b.status from bookings b join profiles u on u.id = b.user_id where u.email = 'w@example.com'`))[0].status).toBe('offered');
  });

  it('manual booking, attendance, refunds (once), notes and comp credits', async () => {
    const s = browser(env); await s.studio();
    const emma = browser(env); await emma.signIn('emma@demo.test');
    const me = (await emma.snap()).me.id;
    const sid = (await q(`select id from sessions where date > date('now', '+3 day') and id not in (select session_id from bookings where user_id = ?) limit 1`, me))[0].id;
    await env.DB.prepare('update sessions set cap = 30 where id = ?').bind(sid).run();
    expect((await s.staff('manual_book', { p_session: sid, p_user: me })).ok).toBe(true);
    expect((await s.staff('manual_book', { p_session: sid, p_user: me })).err).toBe('Already booked or waitlisted.');
    const bk = (await q('select id from bookings where session_id = ? and user_id = ?', sid, me))[0].id;
    expect((await s.staff('set_attendance', { p_booking: bk, p_status: 'attended' })).ok).toBe(true);
    const pay = (await q(`select id from payments where status = 'succeeded' limit 1`))[0].id;
    const [r1, r2] = await Promise.all([s.staff('refund_payment', { p_payment: pay }), s.staff('refund_payment', { p_payment: pay })]);
    expect([r1, r2].filter(r => r.ok)).toHaveLength(1);
    expect((await s.staff('save_customer_note', { p_user: me, p_notes: 'Knee injury' })).ok).toBe(true);
    expect((await s.studioSnap()).db.notes[me]).toBe('Knee injury');
    expect((await emma.snap()).db.notes).toEqual({});
    expect((await s.staff('grant_comp_credit', { p_user: me })).ok).toBe(true);
  });

  it('creates repeating sessions with joining links for online classes', async () => {
    const s = browser(env); await s.studio();
    const r = await s.staff('create_sessions', { p_cls: 'live', p_date: '2027-03-01', p_start: '19:30', p_cap: 20, p_repeat: 4 });
    expect(r).toMatchObject({ ok: true, count: 4 });
    const rows = await q(`select s.date, l.link from sessions s join session_links l on l.session_id = s.id where s.cls = 'live' and s.date >= '2027-03-01' order by s.date`);
    expect(rows.map(x => x.date)).toEqual(['2027-03-01', '2027-03-08', '2027-03-15', '2027-03-22']);
    expect((await s.staff('create_sessions', { p_cls: 'live', p_date: '2027-03-01', p_start: '19:30', p_cap: 20, p_repeat: 60 })).err).toMatch(/52/);
  });

  it('adds, edits and removes classes and instructors, archiving anything used', async () => {
    const s = browser(env); await s.studio();
    const ins = await s.staff('save_instructor', { p_name: 'Ali Khan', p_role: '', p_bio: 'Hi' });
    expect(ins).toMatchObject({ ok: true, id: 'ali-khan' });
    const cls = await s.staff('save_class', { p_name: 'Yin', p_cat: 'Yin', p_ins: 'ali-khan', p_dur: 60, p_level: '', p_price: 1000, p_pass: true, p_format: 'In studio', p_img: '', p_descr: '', p_access: '' });
    expect(cls).toMatchObject({ ok: true, id: 'yin' });
    expect((await s.staff('remove_instructor', { p_id: 'ali-khan' })).archived).toBe(true);
    expect((await s.staff('remove_class', { p_id: 'yin' })).msg).toBe('Yin has been removed.');
    expect((await s.staff('remove_class', { p_id: 'hatha' })).archived).toBe(true);
    expect((await s.staff('set_settings', { p_cancel_hours: 99, p_offer_hours: 2, p_reminders: true })).err).toBe('That value is out of range.');
    expect((await s.staff('set_settings', { p_cancel_hours: 12, p_offer_hours: 3, p_reminders: false })).ok).toBe(true);
    expect((await s.staff('set_kids_category', { p_cat: '' })).ok).toBe(true);
    expect((await s.studioSnap()).db.settings).toMatchObject({ cancel_hours: 12, offer_hours: 3, reminders: false, kids_category: null });
  });

  it('the owner can reset the demo', async () => {
    const s = browser(env); await s.studio('son@demo.test');
    expect((await s.staff('reset_demo')).ok).toBe(true);
    expect((await q(`select count(*) n from sessions`))[0].n).toBeGreaterThan(50);
  });
});

describe('Cloudflare Access', () => {
  it('lets in an owner email and an admin profile, and refuses anyone else', async () => {
    const keys = await crypto.subtle.generateKey({ name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }, true, ['sign', 'verify']);
    const jwk = { ...(await crypto.subtle.exportKey('jwk', keys.publicKey)), kid: 'k1' };
    const b64 = (x: string | Uint8Array) => btoa(typeof x === 'string' ? x : String.fromCharCode(...x)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const team = 'https://team.cloudflareaccess.com';
    const token = async (email: string) => {
      const h = b64(JSON.stringify({ alg: 'RS256', kid: 'k1' })), p = b64(JSON.stringify({ aud: ['aud1'], iss: team, exp: Date.now() / 1000 + 600, email }));
      const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', keys.privateKey, new TextEncoder().encode(`${h}.${p}`)));
      return `${h}.${p}.${b64(sig)}`;
    };
    const real = globalThis.fetch;
    globalThis.fetch = (async (url: string) => (String(url).startsWith(team) ? new Response(JSON.stringify({ keys: [jwk] })) : real(url))) as any;
    try {
      const e = { ...env, ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com', ACCESS_AUD: 'aud1', OWNER_EMAILS: 'owner@studio.test' };
      const b = browser(e);
      const asOwner = { 'cf-access-jwt-assertion': await token('owner@studio.test') };
      const snap = await b.call('/api/studio/snapshot', undefined, asOwner);
      expect(snap.status).toBe(200);
      expect(snap.body.me.email).toBe('owner@studio.test');
      expect((await b.call('/api/studio/rpc/set_kids_category', { p_cat: 'Kids & Teens' }, asOwner)).body.ok).toBe(true);
      // A live studio can never wipe its data with the demo reset.
      expect((await b.call('/api/studio/rpc/reset_demo', {}, asOwner)).body.err).toMatch(/only be reset on the demo/);
      // Ruth is an admin profile (from the demo data), so her email is let in too.
      expect((await b.call('/api/studio/snapshot', undefined, { 'cf-access-jwt-assertion': await token('ruth@demo.test') })).status).toBe(200);
      const cust = { 'cf-access-jwt-assertion': await token('emma@demo.test') };
      expect((await b.call('/api/studio/snapshot', undefined, cust)).status).toBe(401);
      expect((await b.call('/api/studio-me', undefined, cust)).body).toMatchObject({ signIn: 'access', me: null, refusedEmail: 'emma@demo.test' });
      expect((await q(`select * from audit where action like 'Blocked attempt%'`)).length).toBe(1);
    } finally { globalThis.fetch = real; }
  });
});
