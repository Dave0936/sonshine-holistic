import { useCallback, useEffect, useRef, useState } from 'react';
import type { Db, Result } from './types';

// The apps talk to the Cloudflare Worker (app/worker), never to the database. The customer app and
// Studio Management keep separate sign-ins, so both can be open side by side as different people:
// customers have a cookie from an emailed code; staff come through Cloudflare Access (or, in the
// demo, a demo login). Studio calls go under /api/studio, which Access guards.

export interface User { id: string; email: string }
export type Side = 'customer' | 'studio';
export interface StudioMe { signIn: 'access' | 'demo' | 'none'; me: User | null; refusedEmail?: string; demoStaff?: { email: string; first: string; last: string; role: string }[] }
export interface StartResult { ok?: boolean; err?: string; staff?: boolean; needName?: boolean; sent?: boolean; demoCode?: string }

/** Thrown when the studio side isn't signed in (or Access wants a fresh sign-in). */
class SignedOut extends Error {}

async function call(path: string, json?: unknown): Promise<any> {
  const res = await fetch(path, {
    method: json === undefined ? 'GET' : 'POST',
    headers: json === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: json === undefined ? undefined : JSON.stringify(json),
    credentials: 'same-origin',
    // Cloudflare Access answers an expired sign-in with a redirect to its own page: that means signed out.
    redirect: 'manual',
  });
  if (res.type === 'opaqueredirect' || res.status === 401) throw new SignedOut();
  const body = await res.json().catch(() => null);
  if (!body) throw new Error(`The studio answered ${res.status}.`);
  return body;
}

export function makeClient(side: Side) {
  const listeners = new Set<() => void>();
  const changed = () => listeners.forEach(f => f());
  const api = side === 'studio' ? '/api/studio' : '/api';
  return {
    side,
    onChange(f: () => void) { listeners.add(f); return () => { listeners.delete(f); }; },
    /** Everything this side may see, and who is signed in (null when nobody is). */
    async snapshot(): Promise<{ me: User | null; db: Db | null }> {
      try { return await call(`${api}/snapshot`); }
      catch (e) { if (e instanceof SignedOut) return { me: null, db: null }; throw e; }
    },
    rpc: (fn: string, args: Record<string, unknown>): Promise<Result> =>
      call(`${api}/rpc/${fn}`, args).catch(e => (e instanceof SignedOut ? { err: 'Please sign in again.' } : { err: 'Something went wrong — please try again. (' + e.message + ')' })),

    // Customer sign-in: an email, then (for a new account) a name, then the emailed code.
    startSignIn: (email: string, first?: string, last?: string): Promise<StartResult> => call('/api/auth/start', { email, first, last }),
    async verifyCode(email: string, code: string): Promise<{ ok?: boolean; err?: string; staff?: boolean; created?: boolean; first?: string }> {
      const r = await call('/api/auth/verify', { email, code });
      if (r.ok) changed();
      return r;
    },

    // Studio sign-in.
    studioMe: (): Promise<StudioMe> => call('/api/studio-me'),
    async demoStudioSignIn(email: string): Promise<{ ok?: boolean; err?: string }> {
      const r = await call('/api/studio-demo', { email });
      if (r.ok) changed();
      return r;
    },
    /** Cloudflare Access signs people in on its own page, then brings them back to /studio. */
    accessSignIn() { const u = new URL(location.href); u.pathname = '/studio'; location.href = u.toString(); },

    async signOut(how?: StudioMe['signIn']) {
      if (side === 'studio' && how === 'access') { location.href = '/cdn-cgi/access/logout'; return; }
      await call(side === 'studio' ? '/api/studio-signout' : '/api/auth/signout', {}).catch(() => null);
      changed();
    },
  };
}
export type StudioClient = ReturnType<typeof makeClient>;

export function useStudio(sb: StudioClient, _name: string) {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [db, setDb] = useState<Db | null>(null);
  const [error, setError] = useState('');
  const seq = useRef(0);

  const load = useCallback(async () => {
    const n = ++seq.current;
    try {
      const next = await sb.snapshot();
      if (n !== seq.current) return;
      // Keep the same object while the same person is signed in, so screens don't reset.
      setUser(u => (u && next.me && u.id === next.me.id ? u : next.me ?? null));
      setDb(next.db); setError('');
    } catch (e: any) {
      if (n === seq.current) setError(/fetch|network/i.test(e?.message || '') ? 'Couldn’t reach the studio — check your connection and try again.' : e?.message || 'Something went wrong loading the studio.');
    }
  }, [sb]);

  // Reload on sign-in/out, when the app comes back to the foreground, and every 30s for capacity counts.
  useEffect(() => {
    load();
    const off = sb.onChange(load);
    const iv = setInterval(load, 30000);
    const vis = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', vis);
    return () => { off(); clearInterval(iv); document.removeEventListener('visibilitychange', vis); };
  }, [sb, load]);

  // Calls a booking-engine action, then refreshes so every screen reflects the result.
  const rpc = useCallback(async (fn: string, args: Record<string, unknown> = {}): Promise<Result> => {
    const r = await sb.rpc(fn, args);
    await load();
    if (r.err && /Not authorised/.test(r.err)) return { err: 'Not authorised.' };
    return r ?? { ok: true };
  }, [sb, load]);

  return { user, db, error, reload: load, rpc };
}
