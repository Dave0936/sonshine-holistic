// Email through Resend, as in Du Beau. Every message is logged in `outbox` (subject only: a code
// never is). Without a key it is logged as "mocked" and nothing leaves.

import { nowIso, uuid, type Db } from './db';
import { emailsOn, type Env } from './env';

export async function sendEmail(env: Env, db: Db, m: { to: string; subject: string; text: string; kind: string }): Promise<'sent' | 'mocked' | 'failed'> {
  let status: 'sent' | 'mocked' | 'failed' = 'mocked', error: string | null = null;
  if (emailsOn(env)) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: env.EMAIL_FROM, to: m.to, subject: m.subject, text: m.text }),
      });
      if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`);
      status = 'sent';
    } catch (e) {
      status = 'failed';
      error = (e as Error).message;
    }
  }
  await db.write([db.sql('insert into outbox (id, recipient, subject, kind, status, error, created_at) values (?, ?, ?, ?, ?, ?, ?)', uuid(), m.to, m.subject, m.kind, status, error, nowIso())]);
  return status;
}
