-- Reminder emails before a class, and dates the studio is closed.
-- Additive only: the app before this change keeps working with these tables in place.

-- One row per booking that has had its reminder, so the scheduled job never sends two.
create table reminders_sent (
  booking_id text primary key references bookings(id) on delete cascade,
  at text not null
);

-- Dates the studio is closed (holidays, building work). New sessions can't be added on them,
-- and adding a closure cancels the sessions already booked in.
create table closures (
  id text primary key,
  start_date text not null,
  end_date text not null check (end_date >= start_date),
  reason text not null default '',
  created_at text not null,
  by text references profiles(id) on delete set null
);
create index closures_dates on closures (start_date, end_date);

-- Emails waiting to go out. Actions add to it in the same batch as the change they describe, so
-- an email is queued only if the change happened. The Worker sends them straight after the
-- action, and the scheduled job sends whatever is left. Sent rows are deleted (outbox keeps the
-- subject). mock = 1 for demo accounts, which are logged but never emailed.
create table email_queue (
  id text primary key,
  recipient text not null,
  subject text not null,
  body text not null,
  kind text not null,
  mock integer not null default 0,
  created_at text not null
);
