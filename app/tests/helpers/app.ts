// Calls the Worker the way a browser would, keeping each person's cookies.
import { app } from '../../worker/index';
import { fakeD1, type FakeD1 } from './fake-d1';

export const ctx = { waitUntil: () => {}, passThroughOnException: () => {}, props: {} } as unknown as ExecutionContext;

export function testEnv(extra: Record<string, unknown> = {}) {
  return { DB: fakeD1(), DEMO_AUTH: 'true', ...extra } as Record<string, unknown> & { DB: FakeD1 };
}

export function browser(env: Record<string, unknown>) {
  const jar = new Map<string, string>();
  async function call(path: string, json?: unknown, headers: Record<string, string> = {}) {
    const h = new Headers(headers);
    if (jar.size) h.set('cookie', [...jar].map(([k, v]) => `${k}=${v}`).join('; '));
    if (json !== undefined) h.set('content-type', 'application/json');
    const res = await app.request(path, { method: json !== undefined ? 'POST' : 'GET', headers: h, body: json !== undefined ? JSON.stringify(json) : undefined }, env, ctx);
    for (const sc of res.headers.getSetCookie?.() ?? []) {
      const [kv] = sc.split(';'); const [k, ...v] = kv.split('=');
      if (/Max-Age=0/i.test(sc) || v.join('=') === '') jar.delete(k.trim()); else jar.set(k.trim(), v.join('='));
    }
    const text = await res.text();
    let body: any = text;
    try { body = JSON.parse(text); } catch {}
    return { status: res.status, body };
  }
  return {
    call,
    jar,
    /** Signs in on the customer side with an emailed code (shown on screen in the demo). */
    async signIn(email: string, first = 'Test', last = 'Person') {
      let r = await call('/api/auth/start', { email });
      if (r.body.needName) r = await call('/api/auth/start', { email, first, last });
      if (!r.body.demoCode) throw new Error('no code: ' + JSON.stringify(r.body));
      const v = await call('/api/auth/verify', { email, code: r.body.demoCode });
      if (!v.body.ok) throw new Error('verify failed: ' + JSON.stringify(v.body));
      return v.body;
    },
    async studio(email = 'son@demo.test') {
      const r = await call('/api/studio-demo', { email });
      if (!r.body.ok) throw new Error('studio sign-in failed: ' + JSON.stringify(r.body));
    },
    rpc: (fn: string, args: Record<string, unknown> = {}) => call(`/api/rpc/${fn}`, args).then(r => r.body),
    staff: (fn: string, args: Record<string, unknown> = {}) => call(`/api/studio/rpc/${fn}`, args).then(r => r.body),
    snap: () => call('/api/snapshot').then(r => r.body),
    studioSnap: () => call('/api/studio/snapshot').then(r => r.body),
  };
}
