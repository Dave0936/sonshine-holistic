# Clients

Each folder here is one business that runs on this app. The code in `app/` is shared; everything that makes a
copy look and read like a particular business lives in its folder:

```
clients/<id>/
  client.ts    business details, sector wording, copy, feature switches (must match app/src/config/schema.ts)
  theme.css    brand colours, brand-tinted surfaces and fonts (the token names in clients/sonshine/theme.css)
  public/      logo, photos (public/assets/…) and app icons (icon.svg, apple-touch-icon.png, icon-512.png)
  seed.ts      reference data (instructors, classes, passes, services, events) and the demo story
  wrangler.toml  that client's own Worker name, D1 database and settings
```

Build or run a client with the `CLIENT` environment variable (default `sonshine`):

```bash
cd app
CLIENT=sonshine npm run dev
CLIENT=<id> npm run build      # static files in app/dist
```

The build writes the page title, meta tags and `manifest.webmanifest` from `client.ts`, and copies that client's
`public/` folder, so nothing from one client ships in another's app.

## Wording

`client.ts` picks a `sector` (`yoga`, `pilates`, `dance`, `salon`, `grooming`, `therapy`; see
`app/src/config/terms.ts`), which sets words such as class/appointment, instructor/groomer, pass/package,
studio/salon. Override single words with `terms`. Sentences that are specific to the business (welcome
tagline, intros, policy text) are in `copy`.

The `salon`, `grooming` and `therapy` dictionaries are ready, but booking still runs on the class timetable.
One-to-one appointment booking, deposits, intake questions and calendar sync are listed as planned switches
in `features` and are not built yet.

## Database

Brand and wording go in the build; business content the owner changes goes in the database. The kids pass
category is in `settings.kids_category` (Studio Settings in the management app), and the welcome
notification uses `settings.business_name`. Each client has its own D1 database, created from `app/d1/migrations`
and filled from that client's `seed.ts`.

## Adding a client

1. Copy `clients/sonshine` to `clients/<id>`.
2. Edit `client.ts`, `theme.css`, the images and icons, and `seed.ts` (their classes, instructors and passes).
3. Create their database: `npx wrangler d1 create <id> --location weur`, then put its id, a new Worker `name` and
   their `PUBLIC_BASE_URL` in `clients/<id>/wrangler.toml`.
4. From `app/`: `CLIENT=<id> npm run db:migrate`, then `CLIENT=<id> npm run deploy`.
