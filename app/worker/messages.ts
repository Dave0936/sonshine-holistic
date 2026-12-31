// The wording of the emails the booking system sends, from the client's config, so another
// client's emails say their own name, address and words ("lesson", "teacher").

import { C, T } from '../src/config';
import type { Env } from './env';
import { addDays, fmtD, fmtT, fmtTs } from './time';

type Who = { first: string };
type Cls = { name: string; date: string; start_time: string; dur: number; format: string; insName: string };

const sign = (env: Env) => [
  '',
  env.PUBLIC_BASE_URL ? `Open the app: ${env.PUBLIC_BASE_URL}` : '',
  '',
  C.name,
  C.venue.address,
  C.contact.email,
].filter((l, i, a) => l || a[i - 1]).join('\n');

const when = (s: Cls) => `${fmtD(s.date)} at ${fmtT(s.start_time)}`;

const where = (s: Cls) =>
  s.format === 'Online' ? `It’s online: the joining link is in the app under My Bookings.`
    : s.format === 'Hybrid' ? `Join us at ${C.venue.label}, or online with the link in the app under My Bookings.`
      : `Where: ${C.venue.address}`;

/** "today", "tomorrow" or "on Tue 14 Mar", from the London date the email is sent. */
const dayWord = (date: string, today: string) => (date === today ? 'today' : date === addDays(today, 1) ? 'tomorrow' : `on ${fmtD(date)}`);

export function reminderEmail(env: Env, u: Who, s: Cls, o: { today: string; cancelBy: string | null }) {
  return {
    subject: `Reminder: ${s.name} ${dayWord(s.date, o.today)} at ${fmtT(s.start_time)}`,
    text: [
      `Hi ${u.first},`,
      '',
      `This is a reminder of your place on ${s.name} with ${s.insName}, ${when(s)} (${s.dur} minutes).`,
      '',
      where(s),
      '',
      o.cancelBy ? `Can’t make it? Cancel in the app by ${fmtTs(o.cancelBy)} and your credit or payment comes back.` : `Can’t make it? Please cancel in the app so someone else can have your place.`,
      '',
      `You can turn ${T.session} reminders off in the app under Profile.`,
      sign(env),
    ].join('\n'),
  };
}

export function cancelledEmail(env: Env, u: Who, s: Cls, reason: string) {
  return {
    subject: `Cancelled: ${s.name}, ${when(s)}`,
    text: [
      `Hi ${u.first},`,
      '',
      `We’re sorry, but ${s.name} on ${when(s)} has been cancelled${reason ? ` (${reason})` : ''}.`,
      '',
      `Any ${T.bundle} credit or payment for it has been returned to you automatically. You can book another ${T.session} in the app.`,
      sign(env),
    ].join('\n'),
  };
}

export function coverEmail(env: Env, u: Who, s: Cls, newName: string) {
  return {
    subject: `${T.Provider} change: ${s.name}, ${when(s)}`,
    text: [
      `Hi ${u.first},`,
      '',
      `${s.name} on ${when(s)} will now be led by ${newName} instead of ${s.insName}. Your place is just as it was.`,
      '',
      `If you’d rather not go, you can cancel in the app.`,
      sign(env),
    ].join('\n'),
  };
}
