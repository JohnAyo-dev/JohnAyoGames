# Game 03: Draw & Guess

This folder contains the original drawing-stage migration and local PostgreSQL regression tests. The integrated application now lives in the repository root. Apply root migrations `018_draw_and_guess.sql`, `019_draw_guess_stage.sql`, and `020_game03_admin_controls.sql` in order; do not apply only one of them.

## What is implemented

- Authenticated player route `/draw-and-guess`, reusing the existing React app, Supabase client, auth context, player protection, and shared JAGS styling.
- Easy, medium, and hard drawing prompts with 180, 240, and 300 second server timers.
- Pencil, eraser, colors, brush size, undo, redo, clear, canvas snapshots, refresh recovery, and submit.
- Stage 2 opens automatically once seven players have completed all three drawings. The shared artist roster stays open; later finishers join it, and each participant receives a permanently saved random set of six other artists from the roster available when their assignments are created (18 drawings total).
- Since assignments are permanent, players who finish later can draw from a larger shared roster than players assigned earlier. The UI checks for the seven-player unlock automatically while the player is waiting.
- Independent 90 second guess timers, one persisted hint, server checked answers, 50/35 guess points, +5 under five seconds, +75 artist points per correct drawing, Clean Sheet, and Da Vinci finalization.
- Admin prompt CRUD through the existing admin dashboard. Game 03 is published/closed through the existing challenge controls.
- Admin timer and stage configuration, global start deadlines, individual drawing/guess extensions, player/assignment monitoring, submission inspection, and audited raw-score overrides.
- Final score written to the existing `scores` table when an administrator closes and finalizes Game 03.

## Clean Sheet definition

The specification describes six designated challenges but does not identify them among the 18 guesses. At assignment creation, the server randomly marks two assigned drawings per difficulty as the six Clean Sheet challenges. These flags are saved permanently with the assignment set. A correct answer with a hint still counts. All six must be submitted correctly to award 20 raw points.

## Raw score and leaderboard normalization

Raw values remain unchanged: 50 correct without a hint, 35 correct with a hint, +5 correct under five seconds, +75 to the artist per correct guess, +50 per drawing completed under 60 seconds, +20 Clean Sheet, and +100 Da Vinci.

At finalization, each player's Game 03 score is normalized against their actual maximum opportunity:

`ceil(100 × raw points / (55 × outgoing guesses + 75 × incoming drawing assignments + 150 drawing speed points + 120 optional awards))`, capped at 100.

This uses each player's persisted incoming exposure instead of assuming exactly six artists will guess every drawing. The optional-award cap is 20 + 100. The resulting value is written to the existing `scores` row and therefore enters the established leaderboard.

## Timers and persistence

PostgreSQL timestamps drive all timers. The browser only displays a countdown. A first saved drawing snapshot starts the drawing timer; opening a guess starts that guess's 90 second timer. Snapshot saves lock the player's drawing row and replace the prior JSON snapshot, so undo and clear persist too. Guess assignments, hint use, timers, answers, and scoring events are stored in PostgreSQL and survive refresh, sign-out, and another device.

## Setup

From the repository root, configure `.env.local` using `.env.example`, then run `npm install` and `npm run dev`. The browser uses the existing `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` values. No additional dependency is required.

For a no-login solo look at the interaction and styling, open `preview.html` directly in a browser (or double-click it after extracting the project). It is a single self-contained HTML file with inline CSS and JavaScript, uses local storage, and needs no Supabase project or network connection. Its prompts, artists, timers, and points are simulated and never affect tournament data.

Apply all three migrations after reviewing them. Add active prompts in the Admin Dashboard > Draw prompts panel, including an optional hint for each. Configure timer values and stage start cutoffs there. Then publish Draw & Guess using the existing Challenges panel. Close the game before choosing **Finalize closed game** in Draw prompts. Finalization converts raw events plus audited raw adjustments to the leaderboard score and determines Da Vinci from actual incoming assignments; unfinished incoming guesses count as misses.

## Tests and limitations

`tests/draw_tests.sql` checks migration 018 and includes `game03_stage_tests.sql`, which covers assignment cardinality, Clean Sheet selection, configured guess timers, hint scoring, duplicate submissions, admin extensions/overrides, stage closure, review data, and final leaderboard writes. `tests/run.sh` needs PostgreSQL 16, `psql`, and a disposable local database. It does not exercise the browser UI. The production build was verified from the project root; these SQL tests and live multi-user flows must pass in a configured Supabase test project before deployment.

Overall game open/close status remains in the existing challenge editor. The Game 03 admin panel has stage toggles, global start cutoffs, configured timers, individual extensions, review data, and raw score adjustments. Per-player extensions only affect challenges that have not already been submitted. Raw adjustments are applied when the game is finalized; after a correction to a closed result, run finalization again to refresh the leaderboard row.
