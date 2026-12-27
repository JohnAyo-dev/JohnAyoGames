# JohnAyo Games — Season 01

Mobile-first React + Vite + Supabase starter for a private, invite-only 7-day online gaming tournament (16–24 players). Deployed at https://johnayogames.vercel.app.

## Architecture

- **React 18 + Vite** frontend (no custom Node backend, Redis, WebSockets or microservices).
- **Supabase Auth** for player accounts.
- **Supabase Postgres** with Row Level Security on every table.
- **`register-player` Supabase Edge Function** for server-side registration, invite validation, rate limiting, CAPTCHA and the 24-player cap.
- **Supabase Storage** `avatars` bucket (public read, owner-folder writes, 2 MB limit).

## 1. Local setup

```bash
npm install
cp .env.example .env
```

`.env` uses exactly two required Supabase variables plus an optional Turnstile site key:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=YOUR_SUPABASE_PUBLISHABLE_KEY
VITE_TURNSTILE_SITE_KEY=YOUR_TURNSTILE_SITE_KEY
```

Start the dev server: `npm run dev`. Build: `npm run build`.

**Never expose the `service_role` key in `.env` or any frontend code.** It is only read inside the Edge Function from `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, which Supabase injects automatically for deployed functions.

## 2. Vercel environment variables

Set the **same two Supabase variables** in Vercel at **Project Settings → Environment Variables** (for Production, Preview and Development), then **redeploy**:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_PUBLISHABLE_KEY`
- `VITE_TURNSTILE_SITE_KEY` (required once CAPTCHA is enabled)

Vite bakes `VITE_*` variables in at build time, so a redeploy is required after any change.

## 3. Supabase database setup

In the Supabase SQL Editor, run in order:

1. `supabase/migrations/001_initial_schema.sql` (initial install only)
2. `supabase/migrations/002_season01_registration_update.sql` (adds `age_range`, all new registration fields, the 24-player cap, `is_active`, admin policies, rate-limit table, and tightens the avatar bucket to 2 MB)
3. `supabase/migrations/003_role_protection.sql` (trigger blocking role changes via the client API)

Deploy the Edge Function:

```bash
supabase functions deploy register-player
```

Set the Turnstile secret for the function (Supabase Dashboard → Edge Functions → Secrets, or CLI):

```bash
supabase secrets set TURNSTILE_SECRET_KEY=your_turnstile_secret_key
```

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided automatically by Supabase. Without `TURNSTILE_SECRET_KEY` the function skips CAPTCHA verification — set it before going public.

## 4. Invitation codes

Generate one strong random, single-use code per participant. Example SQL:

```sql
insert into public.invite_codes (code_hash, label, expires_at)
values (
  encode(digest(upper('JG-REPLACE-WITH-RANDOM-CODE'), 'sha256'), 'hex'),
  'Season 01 invite 001',
  '2026-12-29 23:59:59+01'
);
```

Each code is single-use (`used_at` is set atomically during registration) and cannot be reused after it expires (`expires_at`). Do not publish codes in the site source. Create 16–24 codes (one per player); the 24th successful registration closes registration automatically.

## 5. Registration workflow

1. Organiser privately distributes invitation codes.
2. Player opens `/register` and completes 5 steps: A Personal information, B Player identity, C Device & availability, D Gaming preferences, E Tournament agreement (4 required rule checkboxes, plus photo consent if a photo was uploaded).
3. The `register-player` Edge Function verifies Turnstile CAPTCHA, IP rate limit, the 24-player cap, and the invitation code, then creates the Auth user and atomically claims the invite + creates the profile via `claim_invite_and_create_profile`.
4. If a profile photo was uploaded, it is uploaded to `avatars/<user_id>/avatar.<ext>` after registration.
5. Player signs in at `/login` → `/dashboard`.

## 6. Admin tools

`/admin` is protected by `profiles.role = 'admin'`. It lists registrations, activates/deactivates players, creates games and enters/updates scores.

**Assign admin roles manually in the database** — self-assignment is blocked by RLS:

```sql
update public.profiles set role = 'admin' where username = 'YOUR_USERNAME';
```

## 7. RLS & privacy summary

- Every table has RLS enabled.
- Players can read/update only their own profile, and cannot change `role` or `is_active`.
- Players cannot write to `scores`, `games`, `submissions`, `matches`, `teams`, `invite_codes` or `registration_attempts`.
- `public.leaderboard` view exposes only `player_id`, `username`, `display_name`, `avatar_path`, `total_points`, `games_scored`, `first_place_finishes` — no email, age range, WhatsApp number, country or city.
- `avatars` bucket is public for read only; uploads/updates are restricted to the owner's `<uid>/` folder, image MIME types only, 2 MB max.
- Rate limiting: max 5 registration attempts per IP per 10 minutes (DB-backed `registration_attempts`).

## 8. Pre-launch checklist

- [ ] Run all three migrations and deploy `register-player`.
- [ ] Set `TURNSTILE_SECRET_KEY` secret + `VITE_TURNSTILE_SITE_KEY` in Vercel, then redeploy.
- [ ] Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in Vercel, then redeploy.
- [ ] Test registration with valid, invalid, expired and already-used codes.
- [ ] Confirm Cloudflare Turnstile blocks automated submissions on the deployed domain.
- [ ] Assign at least one admin manually in the DB; test `/admin`.
- [ ] Test registration on mobile and desktop.
- [ ] Confirm the 24th registration closes registration.
- [ ] Verify RLS policies and storage rules in the Supabase Dashboard (see section 7).
- [ ] Configure Auth settings, password policy and tournament deadlines/games.

## Interest list / Google Form

Any external Google Form must be labelled clearly as an **interest list only** (not registration), so players are not asked to register twice. No Google Form link is embedded in the app.

## Build

```bash
npm run build
```
