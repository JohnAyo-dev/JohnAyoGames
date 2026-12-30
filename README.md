# JohnAyo Games — Season 01

React + Vite + Supabase site for a private, roster-locked 7-day online gaming tournament, with username-based authentication and role-gated dashboards.

## Architecture
- Frontend: React 18 + Vite 6 + React Router 6 (`src/`), multi-page build with standalone HTML pages at the repo root and `app.html` as the React SPA entry.
- Auth/data: Supabase Auth (GoTrue), Postgres with RLS, and two Deno Edge Functions (`supabase/functions/`).
- Root `index.html` is the public homepage. Non-file SPA routes rewrite to `/app.html` via `vercel.json`.
- `src/lib/supabase.js` re-exports the browser client from `src/supabase.js`. Only the publishable/anon key is used in the browser; the service-role key stays strictly in Edge Functions.
- `src/roster.js` holds the public Season 01 identifiers (No., ID, Name, Username — no passwords) used on the login page and dashboards.

## Local setup
```bash
npm install
cp .env.example .env.local
npm start
```
`npm start` serves the Vite app on `http://127.0.0.1:5173`, including the `/login` and `/leaderboard` route fallback.

Set in `.env.local` / Vercel (`VITE_*` only, never the service-role key):
- `VITE_SUPABASE_URL` — optional in production; `src/supabase.js` defaults to the live project URL
- `VITE_SUPABASE_PUBLISHABLE_KEY` (or `VITE_SUPABASE_ANON_KEY`) — optional in production; defaults to the live publishable key

Build & preview:
```bash
npm run build
npm run preview
```

## Vercel
Framework: Vite. `src/supabase.js` falls back to the project's public URL and publishable key, so no `VITE_*` env vars are required for deployment. `vercel.json` rewrites SPA routes to `/app.html` while serving root static `.html` files directly.

## Supabase setup
The connected production project has the foundation migrations `001`–`014`, the admin workflow migrations `015`–`016`, and the Word Smith migration `017` applied:
- `006_auth_system.sql` — adds `player_id`, `status`, `must_change_password`, `updated_at`, DB-generated `JAG-####` / `ADM-####` IDs, trigger/RLS protection, `clear_must_change_password` RPC.
- `007_restore_supabase_grants.sql` — restores legacy broad grants (must be paired with hosted `008_auth_hardening`, which repairs sequences and restores least-privilege grants).
- `009_roster_usernames.sql` — allows `^[A-Za-z0-9_.?¿]{2,30}$` usernames and adds a case-insensitive unique index on `lower(username)`.
- `015_admin_console_workflows.sql` — enables challenge management, submission review, verified score adjustments, score audit history, and announcements.
- `016_sync_player_id_sequence.sql` — keeps generated player IDs above existing roster IDs.
- `017_wordsmith.sql` — installs and seeds the protected Word Smith game.

### Edge Functions
Only two functions are deployed on the project:
- `login-player` (`verify_jwt = false`) — verifies Name + Username (case-insensitive, `.ilike`) + Password against Supabase Auth via the GoTrue password grant, then returns a session and safe profile. Generic `401` on any failure (no account enumeration). Only `status = 'active'` accounts can sign in.
- `admin-players` (`verify_jwt = true`) — caller must be active; any active player or admin may change their own password, while account creation, `set_status`, and `reset_password` require an admin. `create` sends a secure invitation; `create_direct` provisions an active account with an admin supplied password.

Server-side secrets (never in `VITE_*` or this repository):
- `PASSWORD_PEPPER` — appended to every password before it is sent to GoTrue, allowing GoTrue's 6-character minimum to be satisfied while roster passwords remain short and exact. `login-player` and `admin-players` apply the same pepper.
- `SUPABASE_SERVICE_ROLE_KEY` — provided automatically to Edge Functions.

Deploy:
```bash
supabase functions deploy login-player --no-verify-jwt
supabase functions deploy admin-players
```
`supabase/config.toml` declares `verify_jwt = false` for `login-player` and `verify_jwt = true` for `admin-players`. Both enforce CORS against allowed `vercel.app` and localhost origins.

### Season 01 roster
`src/roster.js` contains the 14 public participant entries (numbers `01`–`14`, IDs `JAG-0001`–`JAG-0014`) used to fill the Name and Username fields. The admin account remains in Supabase but is not included in this client-side roster; an administrator can sign in by entering the admin Name and Username manually. The roster is presentation data and does not create accounts or validate passwords. Authentication status and password hashes remain in Supabase Auth.

The login page displays participant rows only (`No. / ID / Name / Username`, no passwords); the administrator account remains in Supabase but is absent from the client roster. Selecting a participant fills Name and Username, leaving only the password to type. Self-registration (`/register`) and `register-player` are disabled/removed. Admins can invite a player by email or directly provision an active account from the Players panel.

## Routes
- `/` — public standalone homepage (`index.html`)
- `/login` — React login page (Name, Username, Password + visibility toggle + Season 01 roster)
- `/player/dashboard` — protected, `role = player`
- `/wordsmith` — protected, `role = player` (Arena 02: The Word Smith)
- `/draw-and-guess` — protected, `role = player` (Arena 03: Draw & Guess)
- `/admin/dashboard` — protected, `role = admin` (overview, players, challenges, submissions, score audit, announcements)
- `/leaderboard` — public-safe standings view
- `/register`, `/dashboard`, `/admin`, `/login.html`, `/register.html` — redirects to `/login`, `/player/dashboard`, `/admin/dashboard`, `/login`, `/login`

Role checks are enforced in React (`AuthContext`, `ProtectedRoute`) and in Postgres (RLS + `prevent_privileged_field_changes` trigger). Privileged profile fields (`role`, `player_id`, `status`, `is_active`, `must_change_password`) can only be changed by `service_role`/`postgres`.

## Verification status
- `npm run build` succeeds.
- The admin workflow migrations and their database objects are present on the connected Supabase project. The `admin-players` Edge Function is active.
- Supabase security checks still report existing project findings, including the public leaderboard view and broad callable-function advisories. Admin RPCs check the caller's active admin role before changing records.

## Game 03 — Draw & Guess

Game 03 uses the existing Supabase Auth session and browser client. The game UI is at `/draw-and-guess`; its player-facing state is provided by protected RPCs, and its prompt bank is managed from **Admin Dashboard → Draw prompts**. See [the Game 03 developer guide](jags-game03/README.md) for the flow, scoring normalization, migration setup, and limitations.

The public Draw & Guess arena page includes both **Enter the Arena** (the authenticated game route) and **Try the Solo Preview** (the standalone demo). To inspect the look and play alone without logging in, open [the standalone solo preview](jags-game03/preview.html) directly in a browser. It keeps demo progress only in local storage and makes no server calls.

Install root migrations `018_draw_and_guess.sql`, `019_draw_guess_stage.sql`, and `020_game03_admin_controls.sql` in order before publishing the game. Migration 018 establishes prompt/drawing tables and drawing RPCs. Migration 019 adds durable canvas snapshots, randomized six-artist assignments, guesses, hints, raw scoring events, prompt management, and finalization into the existing `scores` table. Migration 020 adds configurable stage timers, start cutoffs, stage controls, individual deadline extensions, admin monitoring/review, and audited raw-score overrides. The existing Challenges panel still controls overall draft/published/closed status. Do not deploy these migrations to production until reviewed and tested in a disposable Supabase project.
