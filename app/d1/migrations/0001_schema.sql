-- Sonshine Hollistic on Cloudflare D1 (SQLite). One database per client.
--
-- The Worker (app/worker) is the only thing that reads or writes these tables: the browser never
-- reaches the database. Every rule that must hold even when two people act at the same moment is
-- enforced here, by a trigger, an index or a check, because D1 has no row locks. The Worker reads,
-- decides, then writes everything for one action in a single batch, which D1 applies all-or-nothing.
--
-- Conventions: ids are text (UUIDs, or slugs for reference data). Dates are 'YYYY-MM-DD' and times
-- 'HH:MM' in Europe/London. Timestamps are ISO 8601 in UTC. Money is pence. Booleans are 0 or 1.

-- ---------------------------------------------------------------- reference data
create table settings (
  id integer primary key check (id = 1),
  cancel_hours integer not null default 6 check (cancel_hours between 0 and 72),
  offer_hours integer not null default 2 check (offer_hours between 1 and 24),
  reminders integer not null default 1,
  kids_category text default 'Kids & Teens',
  business_name text not null default 'Sonshine Hollistic'
);
insert into settings (id) values (1);

create table instructors (
  id text primary key,
  name text not null,
  role text not null default 'Yoga Instructor',
  ini text not null,
  bio text not null default '',
  active integer not null default 1,
  sort integer not null default 0
);

create table classes (
  id text primary key,
  name text not null,
  cat text not null,
  ins text not null references instructors(id),
  dur integer not null default 60,
  level text not null default 'All levels',
  price integer not null default 900 check (price >= 0),
  pass integer not null default 1,
  format text not null default 'In studio' check (format in ('In studio', 'Online', 'Hybrid')),
  img text not null,
  descr text not null default '',
  access text not null default '',
  active integer not null default 1
);

create table products (
  id text primary key,
  name text not null,
  descr text not null default '',
  price integer not null check (price >= 0),
  credits integer not null check (credits > 0),
  weeks integer not null check (weeks > 0),
  scope text not null default 'adult' check (scope in ('adult', 'kids')),
  on_sale integer not null default 1,
  sort integer not null default 0
);

create table events (
  id text primary key,
  name text not null,
  sub text,
  img text not null,
  date text,
  start_time text,
  finish_time text,
  host text not null,
  venue text not null,
  price integer check (price >= 0),
  early integer check (early >= 0),
  early_until text,
  cap integer check (cap > 0),
  deadline text,
  published integer not null default 1,
  kind text not null default 'book' check (kind in ('book', 'enquire')),
  descr text not null default '',
  info text not null default ''
);

create table services (
  id text primary key,
  name text not null,
  practitioner text not null,
  img text not null,
  duration text not null,
  price_label text not null,
  location text not null,
  descr text not null default '',
  prep text not null default '',
  caution text not null default '',
  sort integer not null default 0
);

-- ---------------------------------------------------------------- people
create table profiles (
  id text primary key,
  first text not null default '',
  last text not null default '',
  email text not null unique,
  role text not null default 'customer' check (role in ('customer', 'admin', 'owner')),
  phone text not null default '',
  active integer not null default 1,
  reminders integer not null default 1,
  marketing integer not null default 0,
  demo integer not null default 0,
  joined text not null
);
create index profiles_role on profiles (role);

-- Staff-only notes live apart from profiles so customers can never be sent them.
create table customer_notes (
  user_id text primary key references profiles(id) on delete cascade,
  notes text not null default '',
  updated_at text not null
);

-- Sign-in: emailed codes, the attempts at them, and the sessions they open.
-- A session's id is the SHA-256 of the cookie token, so the table never holds a usable token.
create table sign_ins (
  id text primary key,
  kind text not null check (kind in ('code', 'try', 'session', 'studio')),
  email text not null,
  user_id text references profiles(id) on delete cascade,
  code_hash text,
  first text,
  last text,
  expires_at text not null,
  created_at text not null
);
create index sign_ins_email on sign_ins (email, kind);

-- ---------------------------------------------------------------- timetable
create table sessions (
  id text primary key,
  cls text not null references classes(id),
  date text not null,
  start_time text not null,
  dur integer not null check (dur > 0),
  cap integer not null check (cap > 0),
  ins text not null references instructors(id),
  status text not null default 'scheduled' check (status in ('scheduled', 'cancelled')),
  waitlist integer not null default 1,
  format text not null check (format in ('In studio', 'Online', 'Hybrid'))
);
create index sessions_date on sessions (date);

-- Joining links are only sent to staff and to customers with a confirmed place.
create table session_links (
  session_id text primary key references sessions(id) on delete cascade,
  link text not null
);

-- ---------------------------------------------------------------- money & credits
create table payments (
  id text primary key,
  user_id text not null references profiles(id) on delete cascade,
  ref text not null,
  amount integer not null check (amount >= 0),
  kind text not null check (kind in ('Class', 'Pass', 'Event')),
  label text not null,
  at text not null,
  status text not null check (status in ('succeeded', 'failed', 'refunded')),
  booking_id text,
  product_id text references products(id),
  refunded_at text,
  -- Changes with every update, so a write can tell whether somebody else got there first.
  ver text not null default ''
);
create index payments_user on payments (user_id);
create index payments_at on payments (at);

create table passes (
  id text primary key,
  user_id text not null references profiles(id) on delete cascade,
  product text not null references products(id),
  purchased text not null,
  expires text not null,
  total integer not null check (total > 0),
  payment_id text references payments(id),
  comp integer not null default 0
);
create index passes_user on passes (user_id);

-- Append-only credit ledger: a pass balance is always sum(delta).
create table ledger (
  id text primary key,
  pass_id text not null references passes(id) on delete cascade,
  delta integer not null check (delta <> 0),
  reason text not null,
  booking_id text,
  at text not null,
  by text references profiles(id) on delete set null
);
create index ledger_pass on ledger (pass_id);
-- A booking takes at most one credit and gives at most one back, however often it is cancelled.
create unique index ledger_one_debit_per_booking on ledger (booking_id) where booking_id is not null and delta < 0;
create unique index ledger_one_credit_per_booking on ledger (booking_id) where booking_id is not null and delta > 0;

create trigger ledger_no_overdraw before insert on ledger when new.delta < 0
begin
  select raise(abort, 'no-credits')
  where coalesce((select sum(delta) from ledger where pass_id = new.pass_id), 0) + new.delta < 0;
end;
create trigger ledger_append_only before update on ledger
begin
  select raise(abort, 'ledger-append-only');
end;

-- ---------------------------------------------------------------- bookings
create table bookings (
  id text primary key,
  user_id text not null references profiles(id) on delete cascade,
  session_id text not null references sessions(id) on delete cascade,
  status text not null check (status in ('confirmed', 'waitlisted', 'offered', 'attended', 'noshow', 'cancelled')),
  method text check (method in ('pass', 'card', 'free', 'manual')),
  pass_id text references passes(id),
  payment_id text references payments(id),
  amount integer not null default 0,
  created text not null,
  cancelled_at text,
  late integer not null default 0,
  offer_until text,
  ver text not null default ''
);
create index bookings_session on bookings (session_id, status);
create index bookings_user on bookings (user_id);
-- One live booking per customer per session: the database refuses double booking.
create unique index bookings_one_active_per_user on bookings (user_id, session_id)
  where status in ('confirmed', 'waitlisted', 'offered', 'attended', 'noshow');

-- A place is held by confirmed, offered, attended and no-show bookings. Nothing may hold more
-- places than the session's capacity, or a place on a cancelled session.
create trigger bookings_capacity_insert before insert on bookings
when new.status in ('confirmed', 'offered', 'attended', 'noshow')
begin
  select raise(abort, 'session-cancelled') where (select status from sessions where id = new.session_id) = 'cancelled';
  select raise(abort, 'session-full')
  where (select count(*) from bookings where session_id = new.session_id and status in ('confirmed', 'offered', 'attended', 'noshow'))
     >= (select cap from sessions where id = new.session_id);
end;
create trigger bookings_capacity_update before update of status on bookings
when new.status in ('confirmed', 'offered', 'attended', 'noshow') and old.status not in ('confirmed', 'offered', 'attended', 'noshow')
begin
  select raise(abort, 'session-cancelled') where (select status from sessions where id = new.session_id) = 'cancelled';
  select raise(abort, 'session-full')
  where (select count(*) from bookings where session_id = new.session_id and status in ('confirmed', 'offered', 'attended', 'noshow'))
     >= (select cap from sessions where id = new.session_id);
end;
-- Capacity can't drop below the places already held.
create trigger sessions_capacity_floor before update of cap on sessions
begin
  select raise(abort, 'cap-below-taken')
  where new.cap < (select count(*) from bookings where session_id = new.id and status in ('confirmed', 'offered', 'attended', 'noshow'));
end;

create table event_bookings (
  id text primary key,
  user_id text not null references profiles(id) on delete cascade,
  event_id text not null references events(id) on delete cascade,
  status text not null default 'confirmed' check (status in ('confirmed', 'cancelled')),
  payment_id text references payments(id),
  amount integer not null default 0,
  created text not null
);
create unique index event_bookings_one_per_user on event_bookings (user_id, event_id) where status = 'confirmed';
create trigger event_bookings_capacity before insert on event_bookings when new.status = 'confirmed'
begin
  select raise(abort, 'event-full')
  where (select cap from events where id = new.event_id) is not null
    and (select count(*) from event_bookings where event_id = new.event_id and status = 'confirmed') >= (select cap from events where id = new.event_id);
end;

-- ---------------------------------------------------------------- requests, messages, audit
create table requests (
  id text primary key,
  user_id text not null references profiles(id) on delete cascade,
  service text not null,
  enquiry text,
  date text not null,
  slot text not null,
  msg text not null default '',
  status text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'completed')),
  created text not null
);

create table notifications (
  id text primary key,
  user_id text not null references profiles(id) on delete cascade,
  text text not null,
  at text not null,
  read integer not null default 0
);
create index notifications_user on notifications (user_id, at);

-- Every email the app sends, or would send once a sender is connected.
create table outbox (
  id text primary key,
  recipient text not null,
  subject text not null,
  kind text not null,
  status text not null check (status in ('sent', 'mocked', 'failed')),
  error text,
  created_at text not null
);

create table audit (
  id text primary key,
  at text not null,
  actor text references profiles(id) on delete set null,
  actor_label text not null,
  action text not null
);
create index audit_at on audit (at);
create trigger audit_no_change before update on audit
begin
  select raise(abort, 'audit-append-only');
end;

create table delete_requests (
  user_id text primary key references profiles(id) on delete cascade,
  at text not null
);

-- A write that finds the row changed since it was read inserts here, which stops the whole batch.
-- The Worker then reads again and decides afresh.
create table guard (code text not null);
create trigger guard_stop before insert on guard
begin
  select raise(abort, 'changed');
end;
