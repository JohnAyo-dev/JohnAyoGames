# JAGS1 Game 02 — The Wordsmith

**SIX CHALLENGES. ONE WORD CHAMPION.**

A self-contained, integratable implementation of Game 02 for **JohnAyo Games Season 01**. This package adds The Wordsmith without rebuilding or duplicating the host tournament platform. It reuses the existing JAGS1 Supabase Auth, player accounts, `public.games`, `public.submissions`, `public.scores`, and `public.leaderboard`.

---

## 1. What belongs to The Wordsmith

| Path | Purpose |
| --- | --- |
| `src/Wordsmith.jsx` | Root game component: phase orchestration, server-driven timer, refresh persistence |
| `src/index.js` | Public entry point exporting `Wordsmith`, `createWordsmithAdapter`, and scoring helpers |
| `src/integration/wordsmithAdapter.js` | **Only** Supabase access layer; wraps the five SECURITY DEFINER RPCs |
| `src/components/` | `WordsmithShell`, `Instructions`, `ModeProgress`, `QuestionCard`, `WordleBoard`, `ModeTransition`, `Results` |
| `src/modes/modeConfig.js` | Mode names, rules, and timer presentation data |
| `src/utils/scoring.js` | Pure scoring and Wordle-feedback helpers (unit-tested) |
| `src/utils/format.js` | Timer and display-name formatting |
| `src/wordsmith.css` | Game-specific styles using JAGS1 colours/fonts/classes |
| `config/wordsmith.config.js` | Timers, point values, hint policy, tie-breaker policy |
| `config/questions.json` | Editable 30-task question bank source of truth |
| `scripts/generate-seed.mjs` | Regenerates the SQL seed block from `config/questions.json` |
| `database/migrations/017_wordsmith.sql` | Self-contained migration: game registration, tables, RLS, RPCs, Wordle dictionary, seed |
| `database/tests/integration_checks.sql` | Read-only SQL assertions to run against Supabase after applying the migration |
| `dev/` | **Development harness only** — local Vite server to test the game in isolation |
| `tests/` | Node test runner suites for scoring, game rules, migration contract, and adapter |
| `ARCHITECTURE.md` | Stage 1 audit of the supplied JAGS1 project and integration decisions |
| `docs/INTEGRATION.md` | Step-by-step host integration instructions |

This package does **not** contain a replacement authentication system, player database, or overall leaderboard.

---

## 2. Dependencies

Runtime (already present in JAGS1):
- `react` `^18.3.1`, `react-dom` `^18.3.1`
- `react-router-dom` `^6.28.0`
- `lucide-react` `^0.468.0`
- `@supabase/supabase-js` `^2.45.0`

Development/testing only: `vite` `^6.4.6`, `@vitejs/plugin-react` `^4.3.4`.

No additional runtime libraries are required.

---

## 3. Run independently for testing

```bash
cd jags1-game-02-the-wordsmith
npm install
cp .env.example .env.local
# fill VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY for your Supabase project
npm run dev
```

The dev harness (`dev/`) uses the **existing JAGS1 `login-player` Edge Function** (`{ name, username, password }` → `supabase.auth.setSession`) to obtain a Season 01 player session, then renders `<Wordsmith supabase={supabase} profile={profile} onSignOut={...} />`. It is for isolated testing only and must not be shipped as the host's auth layer.

Run checks:

```bash
npm test          # scoring, game rules, migration contract, adapter contract
npm run build     # standalone dev-harness production build
npm run generate:seed   # after editing config/questions.json
```

---

## 4. Connect to JAGS1 authentication and player identity

The game never hardcodes a player ID or credentials. The host passes its authenticated Supabase client and loaded player profile:

```jsx
import { Wordsmith } from "./jags1-game-02-the-wordsmith/src/index.js";

<Route
  path="/wordsmith"
  element={
    <ProtectedRoute role="player">
      <Wordsmith supabase={supabase} profile={profile} onSignOut={signOut} />
    </ProtectedRoute>
  }
/>
```

- `supabase`: the host's client from `src/supabase.js`, authenticated with the signed-in player's JWT (anon key + session). All game calls are RPCs that run as `SECURITY DEFINER` and check `auth.uid()` server-side.
- `profile`: the host's `public.profiles` row (`id`, `username`, `display_name`, `full_name`). Used only for display; the server derives the player ID from `auth.uid()`.
- `onSignOut`: optional; renders a Sign Out button when provided.

---

## 5. Supabase configuration & required migrations

Environment variables (client-side, public only — matching the host's existing pattern):

```
VITE_SUPABASE_URL=https://<project-ref>.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=<public-publishable-key>
```

Never place a `service_role` key in client code. The migration grants table access only to `service_role`; players interact solely through revoked/granted RPCs.

Apply `database/migrations/017_wordsmith.sql` to the existing JAGS1 Supabase database (after migrations `001`–`016`). It **does not alter** `public.scores`, `public.leaderboard`, `public.games` schema, or admin functions. It creates:

- Game registration row `slug='wordsmith'`, `status='published'`, `day_number=2`, `max_points=80`.
- `public.wordsmith_questions`, `public.wordsmith_guess_words`, `public.wordsmith_attempts`, `public.wordsmith_mode_runs`, `public.wordsmith_answers`, `public.wordsmith_guesses` (up to six guesses per Wordle puzzle, keyed by `(attempt_id, question_id, guess_number)`) — all with RLS enabled and revoked from `public, anon, authenticated`.
- SECURITY DEFINER RPCs: `wordsmith_start`, `wordsmith_get_state`, `wordsmith_submit_answer`, `wordsmith_use_hint`, `wordsmith_submit_guess`.
- 12,653 allowed Wordle guesses and 30 curated tasks (with safety checks that fail if the seed breaks the 1,050-point or difficulty rules).

No Edge Functions are required: PostgreSQL SECURITY DEFINER functions provide the same server-side authority within the existing Supabase architecture.

---

## 6. How sessions are created & managed

1. `wordsmith_get_state()` returns `{ status: "not_started" }` until the player starts.
2. `wordsmith_start()` creates one `wordsmith_attempts` row (unique per `game_id, player_id`) and the first `wordsmith_mode_runs` row with `expires_at = now() + timer_seconds[1]`.
3. Every RPC and state read calls `_wordsmith_advance(attempt_id)`, which closes any mode whose `expires_at <= now()` using the **server timestamp** and opens the next mode from that exact expiry time. Expired modes never receive extra time.
4. The frontend computes its countdown display from `expires_at` and re-fetches state on reaching zero, so refreshing or reconnecting resumes the same attempt.
5. Modes progress strictly 1 → 6; locked modes cannot be answered (`_wordsmith_active_task` rejects tasks outside `current_mode`).
6. There is **no early-finish button**: modes advance only when their server clock expires, so players cannot bypass the timer. On each mode transition the UI shows a dismissible result summary (mode points, correct/incorrect) and the newly unlocked next mode; the next mode's clock is already running.

---

## 7. How scoring works

**Internal score (0–1,050)** — distribution (2 easy, 2 medium, 1 hard per mode):

| Difficulty | Tasks | Points each | Subtotal |
| --- | ---: | ---: | ---: |
| EASY | 12 | 20 | 240 |
| MEDIUM | 12 | 35 | 420 |
| HARD | 6 | 65 | 390 |
| **Total** | **30** | | **1,050** |

**Hint rule:** one hint per task, deducting 25% rounded down (`easy -5`, `medium -8`, `hard -16`). Incorrect and unanswered tasks earn `0`. No speed bonus; no negative scores. Duplicate submissions are blocked by the `wordsmith_answers` primary key and `closed` flag.

**Tie-breakers (documented, informational):** tournament score → internal score → fewer hints used → faster completion time. Speed never dominates scoring.

**Tournament score (0–80):**

```
Tournament Score = CEILING(Internal Score * 80 / 1050)
                 = CEILING(Internal Score * 8 / 105)
```

Rounded up to the next whole number, clamped to `[0, 80]`, verified by `public.wordsmith_tournament_points(integer)`:

| Internal | Tournament |
| ---: | ---: |
| 1050 | 80 |
| 900 | 69 |
| 750 | 58 |
| 525 | 40 |
| 262 | 20 |
| 0 | 0 |

---

## 8. How results reach the existing leaderboard

When the sixth mode closes (or time expires), `_wordsmith_complete()` runs **once** (guarded by attempt status and `on conflict do nothing`):

- Saves `internal_score`, `tournament_score`, and `completed_at` on `wordsmith_attempts`.
- Inserts a `status='verified'` row into `public.submissions` with a JSON payload containing both scores.
- Inserts **only `tournament_score` (0–80)** into `public.scores` for `(game_id, player_id)`.

Because `public.leaderboard` already sums verified `scores.points`, the host leaderboard updates automatically with no additional adapter or code. The 1,050 internal points are never submitted to `public.scores`.

---

## 9. Connect to main JAGS1 navigation

1. Copy `src/` (excluding `index.js` optionally) into the host `src/` tree — or import directly from a `jags1-game-02-the-wordsmith/` subfolder to keep isolation.
2. Copy `src/wordsmith.css` and import it once (e.g. from `src/styles.css` or `src/App.jsx`). It uses JAGS1's existing `.app-shell`, `.topbar`, `.hero`, `.button`, etc. classes plus `.ws-*` game classes.
3. Add the `/wordsmith` route in `src/App.jsx` using `<ProtectedRoute role="player">` (see section 4).
4. Add `wordsmith` to `spaRoutes` in `vite.config.js`, add `/wordsmith` and `/wordsmith/` rewrites to `vercel.json`, and add a `wordsmith.html` redirect to `/wordsmith` (mirroring `trivia.html`).
5. In `src/pages/player/Dashboard.jsx`, enable the Wordsmith card when `game.slug === "wordsmith"` and link it to `/wordsmith`.

---

## 10. Configure & update the question bank

Edit `config/questions.json` (each entry has `mode`, `position`, `difficulty`, `prompt`, `answer`, `alternatives`, `hint`), then run `npm run generate:seed` to regenerate section 13 of `database/migrations/017_wordsmith.sql`, and re-apply the migration. The `on conflict (mode, position) do update` clause updates existing questions safely. Difficulty point values and hint deductions live in `bank.difficultyPoints` and must match `config/wordsmith.config.js` and the table check constraint.

Timers are configured in `config/wordsmith.config.js` (`MODE_TIMERS_SECONDS`) and persisted in `public.games.config->'mode_timers_seconds'`, so changing the database config updates timers without touching the frontend.

---

## 11. Testing the integration

- `npm test` (23 tests) verifies CEILING tournament conversion against all brief examples, clamping, hint deductions, Wordle duplicate-letter feedback, 25-minute timers, the 30-task/1,050-point distribution, migration invariants, and the adapter's RPC contract.
- `database/tests/integration_checks.sql`: run against the connected Supabase database after applying the migration for read-only assertions on game config, CEILING conversion, no early-finish RPC, dedicated Wordle guesses table, RLS/grants, and SECURITY DEFINER RPCs.
- Manual checks on a test Supabase project with a Season 01 player account: start → answer each mode → verify hint deduction → let a timer expire → refresh mid-mode → check mode transition summary → complete all six modes → confirm `wordsmith_attempts.tournament_score`, `public.scores.points`, and `public.leaderboard` show the 0–80 value.
- Security checks: confirm `anon`/`authenticated` cannot `select` from `wordsmith_questions`, `wordsmith_guess_words`, or `wordsmith_guesses`, cannot submit a second attempt, cannot answer a locked mode, cannot exceed six Wordle guesses, and cannot alter `public.scores`.

---

## 12. Outstanding limitations

- The Wordsmith migration has not been applied to a live Supabase instance as part of this package; the host must apply it and run the manual integration checks above.
- Wordle's allowed-guess dictionary is the bundled 12,653-word list; adding new Wordle answers requires adding them to `wordsmith_guess_words` as well (enforced by the migration's safety check).
- The host is responsible for hiding/locking the Wordsmith dashboard card according to its own publication window; the game enforces `status='published'` on `public.games`.
