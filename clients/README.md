# Clients

Each folder here is one business that runs on this app. The code in `app/` is shared; everything that makes a
copy look and read like a particular business lives in its folder:

```
clients/<id>/
  client.ts    business details, sector wording, copy, feature switches (must match app/src/config/schema.ts)
  theme.css    brand colours, brand-tinted surfaces and fonts (the token names in clients/sonshine/theme.css)
  public/      logo, photos (public/assets/…) and app icons (icon.svg, apple-touch-icon.png, icon-512.png)
  .env         VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY for that client's own Supabase project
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
notification uses `settings.business_name`. Both come from `supabase/migrations/20261218120000_client_settings.sql`.
Until that migration is applied, the app falls back to `kidsCategory` in `client.ts`.

## Adding a client

1. Copy `clients/sonshine` to `clients/<id>`.
2. Edit `client.ts`, `theme.css`, the images and icons, and `.env`.
3. Create the client's Supabase project, apply `supabase/migrations`, then set `business_name` and
   `kids_category` in `settings` and load their own classes, instructors and passes.
4. `CLIENT=<id> npm run build` and deploy `app/dist`.
