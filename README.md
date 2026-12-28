# JohnAyo Games — Season 01

React + Vite + Supabase site for a private, invite-only 7-day online gaming tournament (16–24 players).

## Local setup
`ash
npm install
cp .env.example .env
npm run dev
`
Set in .env:
- VITE_SUPABASE_URL
- VITE_SUPABASE_PUBLISHABLE_KEY (never the service_role key)
- VITE_TURNSTILE_SITE_KEY (optional, Cloudflare Turnstile)

## Vercel
Framework: Vite. Set the same VITE_* env vars in Vercel Project Settings, then redeploy.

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

## Routes
/ landing, /register registration, /login sign-in, /dashboard player dashboard, /admin organiser (role-gated; assign admin manually in DB).
