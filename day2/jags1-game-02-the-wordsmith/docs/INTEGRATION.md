# Integration Contract — The Wordsmith

## Inputs from host

| Prop | Type | Required | Description |
| --- | --- | --- | --- |
| `supabase` | `SupabaseClient` | yes | Host's Supabase client with the signed-in player's JWT (anon key + active session). |
| `profile` | `object` | no | Host's `public.profiles` row for display (`display_name`, `full_name`, `username`). Identity for scoring always comes from `auth.uid()`. |
| `onSignOut` | `() => void` | no | Host sign-out handler; renders the Sign Out nav button when supplied. |

## Render

```jsx
import { Wordsmith } from "./jags1-game-02-the-wordsmith/src/index.js";

<Wordsmith supabase={supabase} profile={profile} onSignOut={signOut} />
```

## Low-level adapter (if you need custom orchestration)

```js
import { createWordsmithAdapter } from "./jags1-game-02-the-wordsmith/src/index.js";

const wordsmith = createWordsmithAdapter({ supabase });
await wordsmith.getState();               // { status: 'not_started' | 'in_progress' | 'completed', ... }
await wordsmith.start();                  // creates one attempt, returns state
await wordsmith.submitAnswer(questionId, answer); // { correct, points_awarded }
await wordsmith.useHint(questionId);      // { hint, deduction }
await wordsmith.submitGuess(questionId, guess);   // { feedback, solved, closed, guesses_remaining, points_awarded }
```

Modes advance only when their server clock expires; there is no early-finish method.

## State shapes

`in_progress`:
```json
{
  "status": "in_progress",
  "current_mode": 1,
  "mode_name": "Word Scramble",
  "mode_count": 6,
  "expires_at": "2026-12-29T12:05:00Z",
  "remaining_seconds": 180,
  "modes": [{ "mode": 1, "name": "Word Scramble", "status": "active", "points": 0, "correct": 0, "incorrect": 0 }],
  "questions": [{
    "question_id": "uuid",
    "position": 1,
    "difficulty": "easy",
    "points": 20,
    "hint_deduction": 5,
    "prompt": "Unscramble: ABBIRT",
    "closed": false,
    "correct": false,
    "points_awarded": 0,
    "hint_used": false,
    "hint": null,
    "guesses": []
  }]
}
```

`completed`:
```json
{
  "status": "completed",
  "modes": [ ... ],
  "internal_score": 1050,
  "max_internal": 1050,
  "tournament_score": 80,
  "max_tournament": 80,
  "performance_percent": 100.0,
  "correct": 30,
  "incorrect": 0,
  "unanswered": 0,
  "hints_used": 0,
  "completion_seconds": 612
}
```

## Verified result handoff to JAGS1 scoring

No host code is needed to submit the score. `_wordsmith_complete()` writes the **0–80 tournament score** directly into `public.scores` (unique per game/player) and a verified `public.submissions` row. `public.leaderboard` already sums verified `scores.points`.

To read the result explicitly:

```js
const { data } = await supabase
  .from("scores")
  .select("points,verified_at")
  .eq("game_id", wordsmithGameId)
  .eq("player_id", profile.id)
  .maybeSingle();
// data.points is the 0-80 tournament score
```

## Host routing checklist

- `src/App.jsx`: `<Route path="/wordsmith" element={<ProtectedRoute role="player"><Wordsmith .../></ProtectedRoute>}/>`
- `src/pages/player/Dashboard.jsx`: enable `game.slug === "wordsmith"` → `/wordsmith`
- `vite.config.js` `spaRoutes`: include `wordsmith`
- `vercel.json`: `{"source": "/wordsmith", "destination": "/app.html"}` and `/wordsmith/`
- `wordsmith.html`: meta-refresh / `location.replace("/wordsmith")` (like `trivia.html`)
