// Who is calling.
//
// Customers sign in with a six-digit code sent to their email (no passwords). A new email gets an
// account on its first sign-in. The session is a random token in an HttpOnly cookie; the database
// keeps only its hash (sign_ins), as in Du Beau.
//
// Studio Management is separate, so both apps can be open side by side as different people:
//  - Cloudflare Access (ACCESS_TEAM_DOMAIN + ACCESS_AUD) guards /studio and /api/studio. Its signed
//    token names an email; an active owner or admin profile with that email is let in, and the
//    emails in OWNER_EMAILS are made owners on their first visit.
//  - In the demo (DEMO_AUTH = "true", no Access), staff pick one of the demo staff logins instead.

import type { Context } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { parseEmails, verifyAccessToken } from './access';
import { Db, nowIso, uuid } from './db';
import { sendEmail } from './email';
import type { Profile } from './engine/core';
import { accessEnabled, demoEnabled, emailsOn, type Env } from './env';
import { hashOf, randomToken, sixDigits } from './tokens';

export const CUSTOMER_COOKIE = 'customer_session';
export const STUDIO_COOKIE = 'studio_session';
// Any Hono context of this app.
type C = Context<{ Bindings: Env; Variables: any }>;

const SESSION_DAYS = 180, STUDIO_HOURS = 12;
const CODE_MIN = 10, MAX_TRIES = 5, CODES_A_DAY = 5;
const DAY = 86_400_000;
const isEmail = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);
const cookieOpts = (c: Context, maxAge: number) => ({ httpOnly: true, secure: new URL(c.req.url).protocol === 'https:', sameSite: 'Lax' as const, path: '/', maxAge });

async function sessionProfile(db: Db, token: string | undefined, kind: 'session' | 'studio'): Promise<Profile | null> {
  if (!token) return null;
  const s = await db.one('select * from sign_ins where id = ? and kind = ?', await hashOf(token), kind);
  if (!s || Date.parse(s.expires_at) <= Date.now() || !s.user_id) return null;
  return db.one<Profile>('select * from profiles where id = ?', s.user_id);
}

export const customerFrom = (c: C, db: Db) => sessionProfile(db, getCookie(c, CUSTOMER_COOKIE), 'session');

/** The staff member calling Studio Management, or null. `email` is an Access sign-in that isn't staff. */
export async function studioFrom(c: C, db: Db): Promise<{ me: Profile | null; email?: string }> {
  const env = c.env;
  if (accessEnabled(env)) {
    const token = c.req.header('cf-access-jwt-assertion') ?? getCookie(c, 'CF_Authorization');
    const email = token ? await verifyAccessToken(token, { teamDomain: env.ACCESS_TEAM_DOMAIN!, aud: env.ACCESS_AUD! }) : null;
    if (!email) return { me: null };
    const known = await db.one<Profile>('select * from profiles where email = ?', email);
    if (parseEmails(env.OWNER_EMAILS).includes(email) && (!known || known.role !== 'owner' || !known.active)) {
      // An owner email is an owner, whatever its profile said before.
      await db.write([
        db.sql(`insert into profiles (id, first, email, role, joined) values (?, ?, ?, 'owner', ?) on conflict (email) do update set role = 'owner', active = 1`, uuid(), email.split('@')[0], email, nowIso()),
      ]);
    }
    const me = await db.one<Profile>(`select * from profiles where email = ? and role in ('owner', 'admin') and active = 1`, email);
    return me ? { me } : { me: null, email };
  }
  if (demoEnabled(env)) {
    const me = await sessionProfile(db, getCookie(c, STUDIO_COOKIE), 'studio');
    return { me: me && me.active && me.role !== 'customer' ? me : null };
  }
  return { me: null };
}

/** Step one: an email. Sends a code, or says what else is needed. */
export async function startSignIn(c: C, db: Db, body: { email?: string; first?: string; last?: string }) {
  const email = String(body.email ?? '').trim().toLowerCase();
  if (!isEmail(email)) return { err: 'Please enter a valid email address.' };
  const p = await db.one<Profile>('select * from profiles where email = ?', email);
  if (p && p.role !== 'customer') return { ok: true, staff: true };
  if (p && !p.active) return { err: 'This account has been deactivated. Please contact the studio.' };
  const first = String(body.first ?? '').trim().slice(0, 60), last = String(body.last ?? '').trim().slice(0, 60);
  if (!p && (!first || !last)) return { ok: true, needName: true };

  const now = Date.now();
  const [[recent]] = await db.reads([db.sql(`select count(*) n from sign_ins where email = ? and kind = 'code' and created_at > ?`, email, nowIso(now - DAY))]);
  if (recent.n >= CODES_A_DAY) return { err: 'That’s a lot of codes for one day. Please use the last one we sent, or try again tomorrow.' };
  const code = sixDigits(), id = uuid();
  await db.write([db.sql(`insert into sign_ins (id, kind, email, user_id, code_hash, first, last, expires_at, created_at) values (?, 'code', ?, ?, ?, ?, ?, ?, ?)`,
    id, email, p?.id ?? null, await hashOf(`${id}:${code}`), first || null, last || null, nowIso(now + CODE_MIN * 60_000), nowIso(now))]);
  const settings = await db.one<{ business_name: string }>('select business_name from settings where id = 1');
  const name = settings?.business_name ?? 'the studio';
  const sent = await sendEmail(c.env, db, {
    to: email, kind: 'sign_in', subject: `Your ${name} sign-in code`,
    text: `Your ${name} sign-in code is ${code}. It works for ${CODE_MIN} minutes.\n\nIf you didn’t ask for it, you can ignore this email.`,
  });
  if (sent === 'failed') return { err: 'We couldn’t send the email just now. Please try again in a minute.' };
  // The demo, with no email sender, shows the code on screen instead.
  return { ok: true, sent: true, demoCode: sent === 'mocked' && demoEnabled(c.env) ? code : undefined, emailsOn: emailsOn(c.env) };
}

/** Step two: the code. Opens a session, making the account if it's new. */
export async function finishSignIn(c: C, db: Db, body: { email?: string; code?: string }) {
  const email = String(body.email ?? '').trim().toLowerCase();
  const code = String(body.code ?? '').replace(/\D/g, '');
  const wrong = { err: 'That code isn’t right, or it has run out. Check the newest email, or ask for a new code.' };
  if (!isEmail(email) || code.length !== 6) return wrong;
  const now = Date.now();
  // The go is written down before anything is checked, so pressing many times at once doesn't buy more tries.
  await db.write([db.sql(`insert into sign_ins (id, kind, email, expires_at, created_at) values (?, 'try', ?, ?, ?)`, uuid(), email, nowIso(now + DAY), nowIso(now))]);
  const [[sent], [tries]] = await db.reads([
    db.sql(`select * from sign_ins where email = ? and kind = 'code' order by created_at desc limit 1`, email),
    db.sql(`select count(*) n from sign_ins where email = ? and kind = 'try' and created_at >= coalesce((select max(created_at) from sign_ins where email = ? and kind = 'code'), '')`, email, email),
  ]);
  if (!sent || Date.parse(sent.expires_at) <= now || tries.n > MAX_TRIES) return wrong;
  if (sent.code_hash !== (await hashOf(`${sent.id}:${code}`))) return wrong;

  let p = await db.one<Profile>('select * from profiles where email = ?', email);
  if (p && p.role !== 'customer') return { ok: true, staff: true };
  if (p && !p.active) return { err: 'This account has been deactivated. Please contact the studio.' };
  const token = randomToken();
  const stmts = [db.sql('update sign_ins set expires_at = ? where id = ?', nowIso(now), sent.id)];
  let welcome = false;
  if (!p) {
    const id = uuid(), biz = (await db.one<{ business_name: string }>('select business_name from settings where id = 1'))?.business_name ?? 'the app';
    stmts.push(db.sql(`insert into profiles (id, first, last, email, joined) values (?, ?, ?, ?, ?) on conflict (email) do nothing`, id, sent.first ?? '', sent.last ?? '', email, nowIso(now)));
    stmts.push(db.sql(`insert into notifications (id, user_id, text, at, read) select ?, id, ?, ?, 0 from profiles where id = ?`, uuid(), `Welcome to ${biz}!`, nowIso(now), id));
    welcome = true;
  }
  stmts.push(db.sql(`insert into sign_ins (id, kind, email, user_id, expires_at, created_at) select ?, 'session', ?, id, ?, ? from profiles where email = ?`,
    await hashOf(token), email, nowIso(now + SESSION_DAYS * DAY), nowIso(now), email));
  await db.write(stmts);
  p = await db.one<Profile>('select * from profiles where email = ?', email);
  setCookie(c, CUSTOMER_COOKIE, token, cookieOpts(c, SESSION_DAYS * 86_400));
  return { ok: true, created: welcome, first: p?.first ?? '' };
}

export async function signOut(c: C, db: Db, cookie: string) {
  const token = getCookie(c, cookie);
  if (token) await db.write([db.sql('delete from sign_ins where id = ?', await hashOf(token))]);
  deleteCookie(c, cookie, { path: '/' });
}

/** Demo only: sign in to Studio Management as one of the demo staff. */
export async function demoStudioSignIn(c: C, db: Db, email: string) {
  if (!demoEnabled(c.env)) return { err: 'Demo logins are switched off.' };
  const p = await db.one<Profile>(`select * from profiles where email = ? and demo = 1 and role in ('owner', 'admin') and active = 1`, String(email ?? '').toLowerCase());
  if (!p) return { err: 'That isn’t one of the demo staff logins.' };
  const token = randomToken(), now = Date.now();
  await db.write([db.sql(`insert into sign_ins (id, kind, email, user_id, expires_at, created_at) values (?, 'studio', ?, ?, ?, ?)`, await hashOf(token), p.email, p.id, nowIso(now + STUDIO_HOURS * 3_600_000), nowIso(now))]);
  setCookie(c, STUDIO_COOKIE, token, cookieOpts(c, STUDIO_HOURS * 3600));
  return { ok: true };
}

/** Old codes, tries and sessions, a few hundred at a time (from the scheduled job). */
export const tidySignIns = (db: Db) =>
  db.write([db.sql(`delete from sign_ins where id in (select id from sign_ins where expires_at < ? limit 500)`, nowIso(Date.now() - DAY))]);
