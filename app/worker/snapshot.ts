// Everything one app needs to draw its screens, in one round trip, filtered by who is asking.
// This replaces Supabase's row-level security: the browser only ever receives these rows.
//   guest     the public catalogue: settings, instructors, classes, passes, services, published events, the timetable,
//             and the days the studio is closed
//   customer  plus their own profile, bookings, passes and credits, payments, requests and notifications,
//             and joining links only for sessions they hold a confirmed place on
//   staff     everything, except other people's notifications

import { shapeAll, type Row } from './db';
import type { Ctx } from './engine/core';
import { addDays, londonDate } from './time';

export async function snapshot(c: Ctx) {
  const { db } = c;
  const me = c.me && c.me.active ? c.me : null;
  const staff = !!me && c.staff && (me.role === 'owner' || me.role === 'admin');
  const today = londonDate(new Date(c.now));
  const from = addDays(today, -120), to = addDays(today, 90);
  const uid = me?.id ?? '';
  const mine = staff ? '1 = 1' : 'user_id = ?';
  const own = (q: string) => (staff ? db.sql(q.replace('%', mine)) : db.sql(q.replace('%', mine), uid));
  const none = db.sql('select 1 where 0');

  const reads = [
    db.sql('select * from settings where id = 1'),
    db.sql('select * from instructors order by sort'),
    db.sql('select * from classes order by name'),
    db.sql('select * from products order by sort'),
    db.sql('select * from services order by sort'),
    db.sql(`select * from events ${staff ? '' : 'where published = 1'} order by date`),
    db.sql('select * from sessions where date between ? and ? order by date, start_time', from, to),
    db.sql(`select s.id session_id,
              sum(case when b.status in ('confirmed', 'attended', 'noshow', 'offered') then 1 else 0 end) taken,
              sum(case when b.status = 'waitlisted' then 1 else 0 end) waiting
            from sessions s left join bookings b on b.session_id = s.id where s.date between ? and ? group by s.id`, from, to),
    db.sql(`select e.id event_id, sum(case when b.status = 'confirmed' then 1 else 0 end) taken from events e left join event_bookings b on b.event_id = e.id group by e.id`),
    !me ? none : staff ? db.sql('select * from profiles order by first') : db.sql('select * from profiles where id = ?', uid),
    !me ? none : own('select * from bookings where % order by created'),
    !me ? none : own('select * from passes where % order by purchased'),
    !me ? none : staff ? db.sql('select * from ledger order by at') : db.sql('select l.* from ledger l join passes p on p.id = l.pass_id where p.user_id = ? order by l.at', uid),
    !me ? none : own('select * from payments where % order by at'),
    !me ? none : own('select * from event_bookings where % order by created'),
    !me ? none : own('select * from requests where % order by created'),
    !me ? none : db.sql('select * from notifications where user_id = ? order by at desc limit 50', uid),
    staff ? db.sql('select * from audit order by at desc limit 100') : none,
    !me ? none : own('select * from delete_requests where % order by at'),
    staff ? db.sql('select * from customer_notes') : none,
    !me ? none : staff ? db.sql('select * from session_links')
      : db.sql(`select l.* from session_links l join bookings b on b.session_id = l.session_id where b.user_id = ? and b.status = 'confirmed'`, uid),
    me && !staff ? db.sql(`select m.id booking_id, (select count(*) from bookings o where o.session_id = m.session_id and o.status = 'waitlisted' and o.created <= m.created) pos
                          from bookings m where m.user_id = ? and m.status = 'waitlisted'`, uid) : none,
    db.sql(`select id, start_date, end_date, reason from closures where end_date >= ? order by start_date`, addDays(today, staff ? -30 : 0)),
  ];
  const [settings, instructors, classes, products, services, events, sessions, avail, evAvail, profiles, bookings, passes, ledger, payments,
    eventBookings, requests, notifs, audit, deleteRequests, notes, links, waitPos, closures] = await db.reads(reads);

  const by = <T>(rows: Row[], k: string, v: (r: Row) => T) => Object.fromEntries(rows.map(r => [r[k], v(r)]));
  return {
    settings: shapeAll('settings', settings)[0],
    instructors: shapeAll('instructors', instructors),
    classes: shapeAll('classes', classes),
    products: shapeAll('products', products),
    services: shapeAll('services', services),
    events: shapeAll('events', events),
    sessions: shapeAll('sessions', sessions),
    profiles: shapeAll('profiles', profiles),
    bookings: shapeAll('bookings', bookings),
    passes: shapeAll('passes', passes),
    ledger: shapeAll('ledger', ledger),
    payments: shapeAll('payments', payments),
    eventBookings: shapeAll('event_bookings', eventBookings),
    requests: shapeAll('requests', requests),
    notifs: shapeAll('notifications', notifs),
    audit: shapeAll('audit', audit),
    deleteRequests,
    notes: by(notes, 'user_id', r => r.notes),
    links: by(links, 'session_id', r => r.link),
    avail: by(avail, 'session_id', r => ({ taken: r.taken ?? 0, waiting: r.waiting ?? 0 })),
    evTaken: by(evAvail, 'event_id', r => r.taken ?? 0),
    waitPos: by(waitPos, 'booking_id', r => r.pos),
    closures,
  };
}
