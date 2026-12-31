// Email through Resend, as in Du Beau. Every message is logged in `outbox` (subject only: a code
// never is). Without a key it is logged as "mocked" and nothing leaves.
//
// Sign-in codes are sent straight away. Everything else (reminders, cancellations, teacher
// changes) is queued in `email_queue` in the same batch as the change it describes, then sent by
// `sendQueued`: straight after the action, and by the scheduled job for anything left over.

import { nowIso, uuid, type Db, type Stmt } from './db';
import { emailsOn, type Env } from './env';

type Status = 'sent' | 'mocked' | 'failed';

async function deliver(env: Env, m: { to: string; subject: string; text: string }, mock = false): Promise<{ status: Status; error: string | null }> {
  if (mock || !emailsOn(env)) return { status: 'mocked', error: null };
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.EMAIL_FROM, to: m.to, subject: m.subject, text: m.text }),
    });
    if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return { status: 'sent', error: null };
  } catch (e) {
    return { status: 'failed', error: (e as Error).message };
  }
}

const outboxStmt = (db: Db, to: string, subject: string, kind: string, r: { status: Status; error: string | null }) =>
  db.sql('insert into outbox (id, recipient, subject, kind, status, error, created_at) values (?, ?, ?, ?, ?, ?, ?)', uuid(), to, subject, kind, r.status, r.error, nowIso());

export async function sendEmail(env: Env, db: Db, m: { to: string; subject: string; text: string; kind: string }): Promise<Status> {
  const r = await deliver(env, m);
  await db.write([outboxStmt(db, m.to, m.subject, m.kind, r)]);
  return r.status;
}

/** Queues an email, to go in the same batch as the change it describes. Demo accounts are only logged. */
export const queueEmail = (db: Db, m: { to: string; subject: string; text: string; kind: string; demo?: unknown }, at = Date.now()): Stmt =>
  db.sql('insert into email_queue (id, recipient, subject, body, kind, mock, created_at) values (?, ?, ?, ?, ?, ?, ?)', uuid(), m.to, m.subject, m.text, m.kind, !!m.demo, nowIso(at));

/**
 * Sends up to `max` queued emails, oldest first, then logs them and takes them off the queue in
 * one batch. Kept small so a run stays well inside the Worker's per-request limits.
 */
export async function sendQueued(env: Env, db: Db, max = 25): Promise<number> {
  const rows = await db.all<{ id: string; recipient: string; subject: string; body: string; kind: string; mock: number }>(
    'select * from email_queue order by created_at limit ?', max);
  if (!rows.length) return 0;
  const stmts: Stmt[] = [];
  for (const q of rows) {
    const r = await deliver(env, { to: q.recipient, subject: q.subject, text: q.body }, !!q.mock);
    stmts.push(outboxStmt(db, q.recipient, q.subject, q.kind, r), db.sql('delete from email_queue where id = ?', q.id));
  }
  await db.write(stmts);
  return rows.length;
}
