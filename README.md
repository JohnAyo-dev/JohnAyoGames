# JohnAyo Games — Season 01 starter

Mobile-first React + Vite + Supabase starter for a private, invite-only tournament.

## Included in this starter

- Red/black tournament landing page.
- Player registration form with invitation code.
- Optional profile photo upload.
- Supabase Auth sign-in.
- Player dashboard shell.
- PostgreSQL schema for profiles, invites, games, submissions, scores, teams, matches and announcements.
- Server-side invitation validation via Supabase Edge Function.
- Public leaderboard view that omits private player details.

## 1. Local setup

```bash
npm install
cp .env.example .env
```

Fill `.env` with your Supabase project URL and anon key:

```env
VITE_SUPABASE_URL=https://YOUR_PROJECT.supabase.co
VITE_SUPABASE_ANON_KEY=YOUR_SUPABASE_ANON_KEY
```

Start the development server:

```bash
npm run dev
```

## 2. Supabase setup

1. Create a Supabase project.
2. Open SQL Editor.
3. Run `supabase/migrations/001_initial_schema.sql`.
4. Deploy the Edge Function:

```bash
supabase functions deploy register-player
```

The Edge Function uses the project's server-side `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` environment variables. Never put the service-role key in the Vite `.env` file or frontend code.

## 3. Create invitation codes

Generate a strong random code for each invited player. Example SQL for one code:

```sql
insert into public.invite_codes (code_hash, label, expires_at)
values (
  encode(digest(upper('JG-REPLACE-WITH-RANDOM-CODE'), 'sha256'), 'hex'),
  'Season 01 invite 001',
  '2026-12-29 23:59:59+01'
);
```

Replace the example with a unique random code and give that code privately to one participant. Each code is single-use.

For 16–24 participants, create one code per person. Do not publish the codes in the website source.

## 4. Registration workflow

1. Organiser privately distributes invitation codes.
2. Player opens `/register`.
3. Player enters personal and device details, email, password and invitation code.
4. The `register-player` Edge Function hashes and validates the invitation code.
5. Supabase Auth creates the account.
6. The database function atomically claims the invite and creates the profile.
7. Player can sign in at `/login`.
8. Optional avatar is uploaded after registration.

## 5. Important pre-launch work

- Configure Supabase Auth and test account creation.
- Set a strong password policy and consider email verification for later seasons.
- Create one invitation code per player.
- Test registration with a valid, invalid, expired and already-used code.
- Confirm avatar upload and public avatar visibility.
- Add an admin-only role assignment process before exposing admin tools.
- Add rate limiting / CAPTCHA to the registration Edge Function before public exposure.
- Configure the exact tournament deadlines and game records in the `games` table.

## Current scope

This is the registration-first foundation. The game interfaces, realtime multiplayer sessions, admin console, automated daily scoring and knockout bracket are not yet implemented. The homepage describes the six planned game categories; it does not claim that those games are playable yet.

## Build

```bash
npm run build
```