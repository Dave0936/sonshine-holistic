// The Cloudflare Worker: the app's API under /api, the built app from static assets, and a
// scheduled job. Customer and Studio Management calls are kept apart so each app has its own
// sign-in, and Cloudflare Access can guard /studio and /api/studio alone.
//
//   GET  /api/snapshot                 everything the customer app may see
//   POST /api/rpc/:fn                  a customer action (book_class, cancel_booking, …)
//   POST /api/auth/start | verify | signout
//   GET  /api/studio-me                who is signed in to Studio Management, and how they can sign in
//   POST /api/studio-demo | studio-signout
//   GET  /api/studio/snapshot          everything, for staff
//   POST /api/studio/rpc/:fn           a staff action, or cancel_booking with staff powers

import { Hono, type Context } from 'hono';
import { CUSTOMER_COOKIE, STUDIO_COOKIE, customerFrom, demoStudioSignIn, finishSignIn, signOut, startSignIn, studioFrom, tidySignIns } from './auth';
import { Db } from './db';
import { NotAuthorised, auditStmt, err, lapseOffers, ok, requireStaff, type Ctx, type Profile, type Result } from './engine/core';
import { cancelBooking, customerActions } from './engine/customer';
import { staffActions } from './engine/staff';
import { sendQueued } from './email';
import { demoEnabled, staffSignIn, type Env } from './env';
import { queueReminders } from './reminders';
import { seedDemo, seedIfEmpty } from './seed';
import { snapshot } from './snapshot';

type App = { Bindings: Env; Variables: { db: Db; staffMe: Profile } };
export const app = new Hono<App>();

const seeded = new WeakSet<D1Database>();
app.use('/api/*', async (c, next) => {
  const db = new Db(c.env.DB);
  // A brand-new demo database fills itself in, once per Worker.
  if (demoEnabled(c.env) && !seeded.has(c.env.DB)) { await seedIfEmpty(db); seeded.add(c.env.DB); }
  c.set('db', db);
  await next();
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
});

const ctx = (c: Context<App>, me: Profile | null, staff: boolean): Ctx => ({ db: c.get('db'), env: c.env, me, staff, now: Date.now() });
const body = async (c: Context<App>) => { try { return (await c.req.json()) ?? {}; } catch { return {}; } };

/** Runs one action and answers with its result, as the Postgres functions did. */
async function run(c: Context<App>, cx: Ctx, fn: ((cx: Ctx, a: any) => Promise<Result>) | undefined) {
  if (!fn) return c.json(err('Unknown action.'), 404);
  try {
    const { emails, ...out } = await fn(cx, await body(c));
    // The action queued emails: send them now, after answering, rather than make staff wait.
    if (emails && out.ok) c.executionCtx.waitUntil(sendQueued(c.env, cx.db).catch(e => console.error('email queue', e)));
    return c.json(out);
  } catch (e) {
    if (e instanceof NotAuthorised) return c.json(err('Not authorised.'), 403);
    throw e;
  }
}

app.get('/api/health', c => c.json({ ok: true }));

// ---------------------------------------------------------------- customer app
app.get('/api/snapshot', async c => {
  const me = await customerFrom(c, c.get('db'));
  return c.json({ me: me && { id: me.id, email: me.email }, db: await snapshot(ctx(c, me, false)) });
});
app.post('/api/rpc/:fn', async c => run(c, ctx(c, await customerFrom(c, c.get('db')), false), customerActions[c.req.param('fn')]));
app.post('/api/auth/start', async c => c.json(await startSignIn(c, c.get('db'), await body(c))));
app.post('/api/auth/verify', async c => c.json(await finishSignIn(c, c.get('db'), await body(c))));
app.post('/api/auth/signout', async c => { await signOut(c, c.get('db'), CUSTOMER_COOKIE); return c.json(ok()); });

// ---------------------------------------------------------------- Studio Management
// Not behind Access: says who is signed in (Access's cookie reaches every path) and how to sign in.
app.get('/api/studio-me', async c => {
  const db = c.get('db');
  const { me, email } = await studioFrom(c, db);
  if (!me && email) {
    // Signed in to Access with an email that isn't staff: log it, as the old app did.
    await db.write([auditStmt(ctx(c, null, false), `Blocked attempt to access studio management (${email})`)]);
  }
  const demoStaff = demoEnabled(c.env) && !me
    ? await db.all(`select email, first, last, role from profiles where demo = 1 and role in ('owner', 'admin') and active = 1 order by role desc`) : undefined;
  return c.json({ signIn: staffSignIn(c.env), me: me && { id: me.id, email: me.email }, refusedEmail: me ? undefined : email, demoStaff });
});
app.post('/api/studio-demo', async c => c.json(await demoStudioSignIn(c, c.get('db'), (await body(c)).email)));
app.post('/api/studio-signout', async c => { await signOut(c, c.get('db'), STUDIO_COOKIE); return c.json(ok()); });

app.use('/api/studio/*', async (c, next) => {
  const { me } = await studioFrom(c, c.get('db'));
  if (!me) return c.json(err('Please sign in to Studio Management.'), 401);
  c.set('staffMe', me);
  await next();
});
const staffCtx = (c: Context<App>) => ctx(c, c.get('staffMe'), true);
app.get('/api/studio/snapshot', async c => {
  const cx = staffCtx(c);
  return c.json({ me: { id: cx.me!.id, email: cx.me!.email }, db: await snapshot(cx) });
});
app.post('/api/studio/rpc/:fn', async c => {
  const fn = c.req.param('fn');
  if (fn === 'cancel_booking') return run(c, staffCtx(c), cancelBooking);
  if (fn === 'reset_demo') return run(c, staffCtx(c), async cx => {
    const me = requireStaff(cx);
    if (me.role !== 'owner') return err('Only the owner can reset the demo.');
    // Reset wipes every table, so it only exists on a demo.
    if (!demoEnabled(c.env)) return err('Demo data can only be reset on the demo.');
    await seedDemo(cx.db, cx.now);
    await cx.db.write([auditStmt(cx, 'Reset demonstration data')]);
    return ok();
  });
  return run(c, staffCtx(c), staffActions[fn]);
});

app.all('/api/*', c => c.json(err('Not found.'), 404));

app.onError((e, c) => {
  console.error(e);
  return c.json(err('Something went wrong — please try again.'), 500);
});

// Everything else is the built app.
app.all('*', async c => (c.env.ASSETS ? c.env.ASSETS.fetch(c.req.raw) : c.text('Assets binding missing', 500)));

export default {
  fetch: app.fetch,
  // Every 15 minutes: lapse waitlist offers that have run out (passing the place on), queue class
  // reminders, send queued emails, and clear old sign-in codes.
  async scheduled(_e: ScheduledController, env: Env, ec: ExecutionContext) {
    ec.waitUntil(runScheduled(env));
  },
} satisfies ExportedHandler<Env>;

export async function runScheduled(env: Env, now = Date.now()) {
  const db = new Db(env.DB), cx: Ctx = { db, env, me: null, staff: false, now };
  await lapseOffers(cx);
  await queueReminders(cx);
  await sendQueued(env, db);
  await tidySignIns(db);
}

