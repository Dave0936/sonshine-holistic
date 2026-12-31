// Cloudflare Access sign-in for Studio Management, as in Du Beau. Access sits in front of /studio
// and /api/studio and asks for an emailed one-time code; each request it lets through carries a
// signed token (Cf-Access-Jwt-Assertion header, and the CF_Authorization cookie). We verify that
// token here with WebCrypto against the team's public keys, then match the email to a staff profile.

export interface AccessConfig {
  /** e.g. https://your-team.cloudflareaccess.com */
  teamDomain: string;
  /** The Access application's AUD tag. */
  aud: string;
}

interface Jwk extends JsonWebKey {
  kid?: string;
}

const KEY_TTL_MS = 60 * 60 * 1000;
const keyCache = new Map<string, { at: number; keys: Map<string, CryptoKey> }>();

const b64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const json = (s: string) => JSON.parse(new TextDecoder().decode(b64url(s)));

export const normaliseTeamDomain = (d: string) => `https://${d.trim().replace(/^https?:\/\//, '').replace(/\/+$/, '')}`;

async function signingKeys(teamDomain: string, force = false): Promise<Map<string, CryptoKey>> {
  const hit = keyCache.get(teamDomain);
  if (hit && !force && Date.now() - hit.at < KEY_TTL_MS) return hit.keys;
  const res = await fetch(`${teamDomain}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error(`Access certs: HTTP ${res.status}`);
  const { keys } = (await res.json()) as { keys: Jwk[] };
  const out = new Map<string, CryptoKey>();
  for (const k of keys) {
    if (k.kty !== 'RSA' || !k.kid) continue;
    out.set(k.kid, await crypto.subtle.importKey('jwk', k, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']));
  }
  keyCache.set(teamDomain, { at: Date.now(), keys: out });
  return out;
}

/** Forget cached keys (tests). */
export const clearAccessKeys = () => keyCache.clear();

/** Returns the verified email, or null for any missing, forged, expired or foreign token. */
export async function verifyAccessToken(token: string, cfg: AccessConfig, now = Date.now()): Promise<string | null> {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const header = json(parts[0]) as { alg?: string; kid?: string };
    const claims = json(parts[1]) as { aud?: string | string[]; iss?: string; exp?: number; nbf?: number; email?: string };
    if (header.alg !== 'RS256' || !header.kid) return null;
    const teamDomain = normaliseTeamDomain(cfg.teamDomain);
    let key = (await signingKeys(teamDomain)).get(header.kid);
    if (!key) key = (await signingKeys(teamDomain, true)).get(header.kid); // keys rotate
    if (!key) return null;
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
    if (!ok) return null;
    const auds = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!auds.includes(cfg.aud)) return null;
    if (claims.iss !== teamDomain) return null;
    const secs = now / 1000;
    if (typeof claims.exp !== 'number' || claims.exp < secs) return null;
    if (typeof claims.nbf === 'number' && claims.nbf > secs + 60) return null;
    return claims.email ? claims.email.trim().toLowerCase() : null;
  } catch {
    return null;
  }
}

export const parseEmails = (list?: string) =>
  (list ?? '')
    .split(/[,\s]+/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
