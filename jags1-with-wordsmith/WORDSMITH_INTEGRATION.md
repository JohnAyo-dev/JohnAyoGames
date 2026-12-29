# The Word Smith (Arena 02)

The game is integrated at `/wordsmith` and uses the signed-in player's existing Supabase session. Game state, timers, answer checks, guesses, and scoring are handled by database functions; answer data is not shipped to the browser.

## Supabase status

Migration `supabase/migrations/017_wordsmith.sql` has been applied to the connected production project. Verification found 30 seeded tasks, 12,653 allowed five-letter guesses, seven game functions, and row-level security enabled on all five Word Smith tables.

The `wordsmith` game record is `published` and appears in the player dashboard. To pause new access, change its status back to `draft`:

```sql
update public.games
set status = 'draft'
where slug = 'wordsmith';
```

## Local development

The app uses the existing Supabase URL and publishable key configuration. `.env.local` is ignored by Git. To use another project, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in that file. Never put a service-role key in browser configuration.

```bash
npm install
npm run dev
npm run build
```

The Word Smith adapter uses the connected Supabase database in development and production.

## Game operations

The frontend calls `wordsmith_start`, `wordsmith_get_state`, `wordsmith_submit_answer`, `wordsmith_submit_guess`, `wordsmith_use_hint`, and `wordsmith_finish_mode`. The database derives player identity from the authenticated session and controls scoring and mode timing.

The migration is safe to apply against the existing game schema through migration 014. It does not publish the game.
