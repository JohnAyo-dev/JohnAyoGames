# The Wordsmith (Arena 02) integration notes

## What this package adds
- `src/pages/Wordsmith.jsx`: the page. Loads state, runs the timers, sends actions to the server.
- `src/wordsmith/`: components, display logic, the live data adapter, and the styles (`wordsmith.css`).
- `src/App.jsx`: two lines only. An import and a route at `/wordsmith`, protected for players.
- `src/wordsmith/adapters/mockAdapter.js`: a stub. The real development mock is not included.

Nothing else changed. Trivia, login, styles, the Supabase client and the auth context are untouched.

## Before players can use it
1. Apply `migrations/017_wordsmith.sql` to the database. Check with the precheck first (see `wordsmith-content`).
2. Set the game to playable when ready: `update public.games set status = 'published' where slug = 'wordsmith';`
3. Optional: add a "Play" link to the player dashboard that points to `/wordsmith`. This package does not add one.

## Adapter switch
- Production always uses the live adapter, which calls the database functions (`wordsmith_start`, `wordsmith_get_state`, `wordsmith_submit_answer`, `wordsmith_submit_guess`, `wordsmith_use_hint`, `wordsmith_finish_mode`).
- No answers and no scoring logic exist in this front end. The server decides every score and every mode change.

## Checks
- Production build succeeds.
- Production files contain no answer words and no mock code (checked by search).
- Full browser run: 21 of 21 checks passed on a phone-sized screen. The run used the development mock, not the live database.
- Database contract: the real functions accept every parameter name the front end sends, and return every field the screens read.

## Not yet tested
- The live Supabase database. Run the staging steps in `STAGING_RUNBOOK.md` first.
- Real multi-device play, slow-network behaviour, and iOS Safari. Test these on staging.
