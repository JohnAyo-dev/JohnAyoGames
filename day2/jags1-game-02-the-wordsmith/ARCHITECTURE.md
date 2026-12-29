# Phase 1 — Source Inspection & Architecture Report

## Source verification (important)

The brief describes the supplied JAGS1 project as "approximately 13,200 lines of Python code". **Verification against the actual supplied workspace shows zero `.py` files.** The supplied project is a **React 18 + Vite 6 + Supabase (Postgres/RLS + Deno Edge Functions) JavaScript application** — consistent with the brief's "Required Technology" section (React, Vite, Supabase). Per the brief's instruction to "verify everything against the supplied source code and actual available configuration", The Wordsmith is built on the **real** stack: React + Vite frontend, PostgreSQL SECURITY DEFINER RPCs in Supabase, and the host's existing `login-player` authentication. No Python backend is introduced, and no unrelated backend is created.

## Supplied JAGS1 architecture (inspected)

| Area | Actual implementation |
| --- | --- |
| Frontend | React 18 + Vite 6 + React Router 6 (`src/App.jsx`, `src/pages/*`, `src/contexts/AuthContext.jsx`), `lucide-react`, `src/styles.css`, `app.html` SPA entry |
| Visual identity | `#100d0e` dark surfaces, primary red `#e32636`, Barlow Condensed headings + DM Sans body, `.app-shell/.topbar/.hero/.stats-strip/.quiz-section/.quiz-wrap/.button.button-red` |
| Auth | Supabase Auth (GoTrue) via `login-player` Edge Function (`verify_jwt=false`) taking `{name, username, password}` with `PASSWORD_PEPPER`, generic `401`, then `supabase.auth.setSession(data.session)`. Profile fields `id,player_id,full_name,display_name,username,role,status,must_change_password,is_active` from `public.profiles` |
| Supabase client | `src/supabase.js` / `src/lib/supabase.js`; `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (or `VITE_SUPABASE_ANON_KEY`); service-role key only in Edge Functions |
| Database | `supabase/migrations/001`–`016`; `public.profiles` (`id = auth.users.id`, `player_id` = `JAG-####`), `public.games` (slug, day_number, status, max_points, config), `public.submissions` (status enum), `public.scores` (`points integer`, unique `game_id+player_id`), `public.score_audit_logs`, `public.leaderboard` view summing verified `scores.points` |
| Existing game pattern | Game 01 Trivia (`src/pages/Trivia.jsx`, migrations `011`, `014`) — RLS-protected answers, SECURITY DEFINER RPCs checking `auth.uid()`, one attempt per player, server timestamps, automatic verified submission + score write |
| Navigation | `src/App.jsx` routes + `ProtectedRoute role="player"`, `vite.config.js` `spaRoutes`, `vercel.json` rewrites, `trivia.html` redirect, `src/pages/player/Dashboard.jsx` links published games |

## Integration points used by Game 02

- **Reused unchanged:** Supabase Auth session (`auth.uid()`), `public.profiles` identity, `public.games`, `public.submissions`, `public.scores`, `public.leaderboard`, admin score workflows, JAGS1 CSS classes/theme.
- **Game 02 owns:** `public.wordsmith_questions`, `public.wordsmith_guess_words`, `public.wordsmith_attempts`, `public.wordsmith_mode_runs`, `public.wordsmith_answers`, `public.wordsmith_guesses`; five player RPCs; React UI + `wordsmith.css`; `config/` + editable `questions.json`.
- **No changes to existing tables/views/functions:** the integer 0–80 tournament score fits `public.scores.points integer`, so the existing `public.leaderboard` updates automatically via `_wordsmith_complete()`.

## Design decisions & conflict resolution

1. **Tournament conversion = CEILING** (`least(80, ceil(internal * 80 / 1050))`), matching the brief's examples `1050→80, 900→69, 750→58, 525→40, 262→20, 0→0`. (An earlier brief specified round-to-nearest; this brief supersedes it.)
2. **Mode timers** `[180, 480, 180, 240, 180, 240]` = 25 minutes; Wordle = 8 minutes. Stored in `public.games.config->'mode_timers_seconds'`; `expires_at` is server-generated and authoritative.
3. **No early-finish button:** modes advance automatically when their server clock expires; adding an early-finish RPC would let players bypass the timer, so none is implemented.
4. **Wordle guesses get a dedicated table** `public.wordsmith_guesses` with `primary key (attempt_id, question_id, guess_number)`, allowing up to six persisted guesses per puzzle (not a single-answer column).
5. **Hint deduction** 25% rounded down (`-5/-8/-16`), one hint per question, recorded server-side.
6. **Dev harness** uses the real `login-player` Edge Function contract (`{name, username, password}` → `setSession`), not a replacement auth system.
