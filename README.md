# JohnAyo Games — Season 01

Plain HTML + CSS + JS site for a private, invite-only 7-day online gaming tournament (16–24 players).

## Run locally
Open with a local static server (not ile://), e.g.:
`ash
npx serve .
`
or VS Code Live Server.

## Configure
Edit config.js (these are public client values):
- SUPABASE_URL
- SUPABASE_ANON_KEY (publishable/anon key only — never the service_role key)
- TURNSTILE_SITE_KEY (optional, Cloudflare Turnstile)

The service-role key is used only inside the egister-player Edge Function (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY env vars, set by Supabase).

## Supabase setup
Run migrations in order in the SQL Editor:
1. supabase/migrations/001_initial_schema.sql
2. supabase/migrations/002_season01_registration_update.sql
3. supabase/migrations/003_role_protection.sql

Deploy the Edge Function and secret:
`ash
supabase functions deploy register-player
supabase secrets set TURNSTILE_SECRET_KEY=your_turnstile_secret_key
`

## Pages
- index.html — landing page
- egister.html — 5-step invite-only registration
- login.html — player sign-in
- dashboard.html — player dashboard
- dmin.html — organiser admin (role-gated; assign admin manually in DB)

## Deploy (Vercel/static)
Deploy the folder as a static site (no build step). Ensure config.js contains the correct public Supabase values before deploying.