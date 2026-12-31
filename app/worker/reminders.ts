// Class reminder emails, run by the scheduled job every 15 minutes.
//
// A confirmed booking gets one reminder in the 24 hours before its class, when Studio Settings
// has reminders on and the customer hasn't turned them off. Someone who booked within 3 hours
// of the start has only just had their confirmation, so they aren't sent one.
// `reminders_sent` makes it once only: its rows go in the same batch as the queued emails, so
// if two runs ever overlapped, the second one's batch is refused and nothing is sent twice.

import { nowIso, type Stmt } from './db';
import { notifyStmt, sessionStart, type Ctx } from './engine/core';
import { queueEmail } from './email';
import { reminderEmail } from './messages';
import { addDays, fmtD, fmtT, londonDate } from './time';

export const REMINDER_HOURS = 24;
const SKIP_IF_BOOKED_WITHIN_HOURS = 3;
const PER_RUN = 20;

export async function queueReminders(c: Ctx): Promise<number> {
  const set = await c.db.one<{ reminders: number; cancel_hours: number }>('select reminders, cancel_hours from settings where id = 1');
  if (!set?.reminders) return 0;
  const today = londonDate(new Date(c.now));
  const rows = await c.db.all(`
    select b.id, b.user_id, b.created, s.date, s.start_time, s.dur, s.format, cl.name, i.name ins_name, u.first, u.email, u.demo
    from bookings b
      join sessions s on s.id = b.session_id
      join classes cl on cl.id = s.cls
      join instructors i on i.id = s.ins
      join profiles u on u.id = b.user_id
    where b.status = 'confirmed' and s.status = 'scheduled' and u.active = 1 and u.reminders = 1
      and s.date between ? and ?
      and not exists (select 1 from reminders_sent r where r.booking_id = b.id)
    order by s.date, s.start_time`, today, addDays(today, 2));

  const due = rows.filter(r => {
    const start = sessionStart(r);
    return start > c.now && start - c.now <= REMINDER_HOURS * 3_600_000 && start - Date.parse(r.created) >= SKIP_IF_BOOKED_WITHIN_HOURS * 3_600_000;
  }).slice(0, PER_RUN);
  if (!due.length) return 0;

  const stmts: Stmt[] = [];
  for (const r of due) {
    const start = sessionStart(r), cancelMs = start - set.cancel_hours * 3_600_000;
    const m = reminderEmail(c.env, r as any, { name: r.name, date: r.date, start_time: r.start_time, dur: r.dur, format: r.format, insName: r.ins_name },
      { today, cancelBy: set.cancel_hours > 0 && cancelMs > c.now ? nowIso(cancelMs) : null });
    stmts.push(
      c.db.sql('insert into reminders_sent (booking_id, at) values (?, ?)', r.id, nowIso(c.now)),
      queueEmail(c.db, { to: r.email, ...m, kind: 'reminder', demo: r.demo }, c.now),
      notifyStmt(c, r.user_id, `Reminder: ${r.name}, ${fmtD(r.date)} at ${fmtT(r.start_time)}.`),
    );
  }
  await c.db.write(stmts);
  return due.length;
}
