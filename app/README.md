# Sonshine Hollistic app

Mobile-first booking app for Sonshine Hollistic (Barden House, Livingston), built from the Claude Design prototype in `../project/`.
It contains two apps that share one booking system, on Cloudflare (a Worker and a D1 database):

- **Customer app**: welcome, sign-in and sign-up, home, timetable (search, filters, 14-day strip), class details and booking (pass, test card or free), waitlists and claiming offered places, My Bookings, passes and credit history, profile, events, services and appointment requests, team, studio and policy, and notifications.
- **Studio Management** (owners and admins): dashboard, timetable and class registers (capacity, instructor, waitlist, attendance, manual bookings, cancelling a session), adding sessions, bookings, customers (credit adjustments, complimentary credits, internal notes, deactivation), appointment requests, events, passes and pricing, payments and refunds, reports with CSV export, instructors, settings and the audit log.

On a computer the page shows both phones side by side; `?layout=customer` or `?layout=owner` shows just one.
On a phone the app fills the screen. It opens on the customer app; open Studio Management from the bottom of Profile, or with `?app=owner`.
It's a PWA, so on iPhone you can use Safari's Share menu, then Add to Home Screen.

## Run

```bash
npm install
npx wrangler d1 migrations apply DB --local -c ../clients/sonshine/wrangler.toml   # once: local database tables
npm run dev:worker   # the Worker and a local D1 database on http://127.0.0.1:8787 (fills itself with demo data)
npm run dev          # in a second terminal: the app with hot reload on http://localhost:5173, /api goes to the Worker
npm test             # booking engine, sign-in and staff tests against the real migrations
```

The app is a white-label template: branding, wording and business details come from a client folder in [`../clients`](../clients/README.md), chosen with `CLIENT=<id>` (default `sonshine`). Each client has its own Worker and its own D1 database, set in `clients/<id>/wrangler.toml`.

## How it fits together

- **One Cloudflare Worker** (`worker/`, using Hono) serves the built app and its API under `/api`. The browser never talks to the database.
- **One D1 database** per client (`d1/migrations`). Every rule that must hold when two people act at the same moment is enforced in the database itself, because D1 has no row locks:
  - a class can't be booked past its capacity, or once it's cancelled (triggers)
  - nobody can hold two places in one class (a unique index)
  - the credit ledger is append-only and can't go below zero, and a booking takes and returns at most one credit
  - event capacity, and one place per person per event
  - the audit log can't be edited
- Each action (`worker/engine`) reads what it needs, decides, then writes everything in one batch that D1 applies all-or-nothing. If someone else changed the same booking or payment in between, the batch is refused and the action is retried with fresh data. Loser of a race for the last place gets "This class is now full" and is not charged.
- **What each person can see** is decided in the Worker (`worker/snapshot.ts`): customers get their own bookings, passes and payments, and joining links only for classes they have a confirmed place in. Staff get everything, including internal notes.
- **Both apps refresh every 30 seconds**, when you come back to them, and straight after every change you make.
- A **cron job** every 15 minutes lapses unanswered waitlist offers and offers the place to the next person, queues class reminders, and sends queued emails.
- **Class reminders:** each confirmed booking gets one email in the 24 hours before its class, when reminders are on in Studio Settings and the customer hasn't turned them off in Profile. People who booked within 3 hours of the start don't get one. `reminders_sent` makes sure nobody gets two.
- **Emails are queued** (`email_queue`) in the same batch as the change they describe, sent straight after the action, and the cron job sends anything left over. That keeps each request inside the Worker's limits even when closing the studio emails dozens of people.
- **Closed dates** (Studio Settings): closing the studio for some days cancels the classes on them, returns credits and payments, and emails everyone booked. New sessions can't be added on closed days, and customers see the closure on the timetable. Reopening doesn't bring cancelled classes back.
- **Time off and cover** (an instructor's page): hand their classes between two dates to another instructor, or cancel them. A class isn't handed to someone already teaching at that time. Everyone booked is emailed.

## Sign-in

- **Customers** sign in with a 6-digit code sent to their email (no passwords). New customers give their name first. Codes last 10 minutes, are single-use, and allow 5 tries; at most 5 codes a day per address. A signed-in phone stays signed in for 180 days.
- **Studio Management** (owners and admins) signs in with **Cloudflare Access**, like Du Beau. The people in `OWNER_EMAILS` become owners the first time they sign in. Customer accounts can never open it.
- **Demo:** with `DEMO_AUTH = "true"` and no Access settings, the code is shown on screen (no email is sent) and Studio Management offers one-tap sign-in as Son or Ruth.

## Demo data

An empty demo database fills itself on first use, built around that day: a timetable from three weeks ago to two weeks ahead, plus demo bookings, passes, payments, events and requests.
In Studio Management, the owner can rebuild it for the current day under **More → Studio Settings → Reset Demo Data**.

| Email | Role |
|---|---|
| emma@demo.test | customer with a pass, bookings and a waitlist place |
| fiona@, gemma@, karen@ … @demo.test | other customers |
| Son Anderson / Ruth Hollis | owner / admin (Studio Management demo buttons) |

## Deploy

The Cloudflare version runs at https://sonshine-holistic-next.david-e1a.workers.dev. The Cloudflare dashboard builds it from this branch (Worker `sonshine-holistic-next`: path `app`, build `npm run build`, deploy `npx wrangler deploy -c ../clients/sonshine/wrangler.toml`).

To deploy by hand instead, from `app/`, signed in to Cloudflare (`npx wrangler login`):

```bash
npm run db:migrate   # create the tables in the client's D1 database
npm run deploy       # build and upload the Worker and the app
```

For a live studio, in `clients/<id>/wrangler.toml`:

1. Set `DEMO_AUTH = "false"`.
2. In Cloudflare Zero Trust, add an Access application for the app's address covering the paths `/studio*` and `/api/studio*`, with a policy for the studio staff's emails. Under its cookie settings, turn off the path attribute (so `/api/studio` gets the cookie too). Put the team domain and the application audience tag in `ACCESS_TEAM_DOMAIN` and `ACCESS_AUD`, and the owners' emails in `OWNER_EMAILS`.
3. For email codes, verify a sending domain in Resend, set `EMAIL_FROM`, and add the key: `npx wrangler secret put RESEND_API_KEY -c ../clients/<id>/wrangler.toml`. Without it, emails are only logged in the `outbox` table.

## Before launch

- **Payments are simulated test payments.** Test card choice "4242" succeeds and "0002" declines. To take real money, connect Stripe Checkout and confirm payments by webhook in the Worker, replacing `testPayment` in `worker/engine/core.ts`.
- **Email** goes through Resend: sign-in codes, class reminders, and emails when the studio cancels a class or changes its instructor. Without `RESEND_API_KEY` they are only logged in the `outbox` table. Booking confirmations are still in-app notifications only. Demo accounts (`@demo.test`) are never emailed.
- **Prices, capacities, the timetable and the policy wording are placeholders** for the studio to confirm. The exceptions are the sound healing and reiki prices, which come from the studio's website.
- **Remove the demo data:** with `DEMO_AUTH = "false"` nothing is seeded and Reset Demo is refused. Start the live studio on a fresh database.
