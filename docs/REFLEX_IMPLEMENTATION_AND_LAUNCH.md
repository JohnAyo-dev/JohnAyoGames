# REFLEX implementation and launch record

## Current implementation map

- `supabase/migrations/021_reflex.sql` owns the competition tables, benchmark snapshots, player state, original Stage 01 RPCs, admin recovery, and the original REFLEX leaderboard. It remains unedited.
- `supabase/migrations/022_reflex_stages_02_06.sql` adds the private stage runtime/event ledger, server challenge generation and validation for Stages 02–06, precise score ledgers/views, and a sanitized state RPC response for those stages.
- `supabase/migrations/20261231220659_reflex_calibration_launch_gate.sql` adds append-only calibration review records and prevents launch unless the latest approval for each stage matches that stage's current benchmark values.
- `supabase/migrations/20270101010653_reflex_approved_recovery_pause.sql` subtracts server-recorded recovery windows from Stages 02–06 completion time only after organiser-approved resume. Stage 01 is not changed.
- `src/pages/Reflex.jsx` remains the existing Stage 01 screen. The additional stage hub and stage play screens are in `src/pages/reflex/StageHub.jsx` and `src/pages/reflex/StagePlay.jsx`.
- Stage definitions live in `src/reflex/stageCatalog.js`. `/reflex/stages` is the stage status hub; `/reflex/stage/:stage` is the Stage 02–06 player interface. `vercel.json` routes deep links to the SPA entry point.
- The existing admin console has a REFLEX section for recovery resolution and per-stage benchmark evidence review. It uses the existing admin-only RPCs; player-facing routes cannot invoke these operations.
- Stages 02–06 have scoped iOS/iPadOS Safari rules for safe-area padding, dynamic viewport heights, touch target sizing, text-field zoom prevention, and short landscape layouts. Those selectors are applied only to the new stage hub/play screens; physical-device validation is still outstanding.
- The official overall board reads `leaderboard_precise`; the REFLEX board reads `reflex_leaderboard_precise`. Both preserve server-calculated ranking order.

## Stage rules and server checks

### Stage 02 — Colour Rush

Twenty-four correct selections. Rounds 1–8 have three choices, 9–16 have four, and 17–24 have six. The server chooses a named colour and option set from the attempt seed. A wrong option adds one mistake and leaves the same round active. The prompt states the colour name and controls show both a text label and swatch.

### Stage 03 — Rapid Fire

Thirty HIT/PASS decisions, with exactly fifteen target trials and fifteen decoys. There are three groups of ten; each group contains five targets and five decoys. The target is a filled star. The decoy set grows from basic shapes to more similar shapes across groups. Any wrong decision adds one mistake and advances. Target classification and order are private server challenge data.

### Stage 04 — Target Hunt

Eighteen boards, with 3×3 on boards 1–6, 4×4 on 7–12, and 5×5 on 13–18. The server creates exactly one target cell per board. A wrong selection adds one mistake and leaves the board active.

### Stage 05 — Flash Memory

Ten sequences with lengths 3, 4, 4, 5, 5, 6, 6, 7, 7, and 8. Four distinct symbols are used. The server releases one symbol at a time. A displayed symbol is shown for 800 ms in the interface; after it is hidden, the next symbol cannot be server-issued until the 300 ms blank interval has elapsed. The browser requests each transition, but server time enforces the minimum intervals. Refresh resumes the current symbol/blank phase using remaining server-calculated time; it does not restart the sequence. Input is closed during presentation. An incorrect complete sequence adds one mistake and starts a new seed-derived sequence of the same length. There is no replay or preview-reset action.

The server controls how many symbols are released. The browser necessarily renders each released symbol; no web implementation can stop a determined player from recording a screen or inspecting their own rendered pixels. It does not send the full sequence or answer key to the browser. Network delay can extend blank intervals beyond 300 ms, so Stage 05 calibration must include network strata.

### Stage 06 — Dodge

Eighteen courses: 2 beats for courses 1–6, 3 beats for 7–12, and 4 beats for 13–18. Every row blocks exactly two of four lanes. A deterministic server generator builds a safe route first, then chooses blocked lanes that preserve it. Each input must stay in the current lane or move one lane. Invalid or blocked movement adds one mistake, discards the course, and generates a fresh route from the attempt seed plus server retry count at the same tier. No frame-rate or animation-speed measurement is used.

All Stages 02–06 complete only after their specified round/course counts. No client supplies an official mistake count, completion timestamp, adjusted time, or score.

## Timing, persistence, and recovery

For Stages 02–06, `started_at` is written by PostgreSQL when the attempt is created. The terminal event time is the database clock sampled after the player/attempt locks are acquired. Raw time is that server time minus `started_at`. It includes request and server queue latency; it is not claimed to be the physical tap time. No client timestamp is used or network latency subtracted. Server clock regression is flagged and stops scoring that event pending an organiser recovery decision.

Each action carries a UUID event ID and challenge round. `reflex_stage_events` stores a database identity order, JSONB payload hash, server receipt time, and replayable response. Replaying the same ID and same payload returns the saved response; reusing the ID with a different payload is rejected. Challenge state and seed remain in private tables. Public RPC state returns only the current prompt.

Unacknowledged browser actions are persisted in local storage as an ordered outbox and retried serially after reconnect. The outbox does not attach or trust client timestamps. A queued input is not official until the server accepts it. Server challenge round/state validation rejects stale or reordered inputs. The browser refresh path reads server state and reconstructs current progress.

No Stage 02–06 wall-clock attempt deadline is added. A player may return later. Official raw time is server wall time from attempt creation to final accepted input minus each organiser-approved recovery interval. A recovery interval begins at the server-recorded request time and ends at the server-recorded approval time. Time before the request still counts; denied requests do not pause time. Pending recovery freezes input. An administrator may approve resume, deny, or recredit under the existing cap. Recredit voids the invalid attempt and creates a replacement in the same attempt-number slot; the additive migration's insert trigger regenerates a fresh challenge/runtime for that replacement.

Recovery eligibility is based on an auditable technical condition and organiser review, not a client clock: server clock regression is automatically flagged; a failed RPC remains in the persistent outbox and is retried idempotently; a refresh or short disconnect alone does not consume another slot or grant a recredit. The player may submit a recovery request while the attempt is open. A pending request freezes stage inputs server-side until an organiser approves resume, approves recredit, or denies it. There is no arbitrary outage-duration cutoff because REFLEX has no overall deadline. A forward server clock jump cannot be reliably distinguished from a player pause with the current database clock; this remains a launch risk.

Attempt resolution is: two completed attempts select the lower adjusted time; one completed plus one failed selects the completed attempt after both slots are terminal; two failed attempts block the player at that stage; a pending recovery leaves the current slot frozen and does not advance; an approved recredit voids the invalid attempt and inserts its replacement in that same numbered slot. A recredit never creates a third official slot.

QUICK TRIGGER remains an explicit timing exception: its existing client event timestamps and event classifier remain as they are. The six stages therefore use two timing trust models until a separately approved Stage 01 timing-only migration.

## Attempts, progression, and scoring

`reflex_start_stage_attempt` locks the player and progression row, validates the current stage and launch/benchmark state, and uses an idempotent start request ID. The existing official-slot unique index and attempt-number check cap each stage at two non-void official attempts. `reflex_stage_action` locks the player, attempt and runtime state. The existing `_reflex_advance_progress` only advances after two terminal slots and at least one completed attempt. Two failed attempts remain blocked; a pending recovery remains in progress; an approved recredit replaces the voided slot.

The database calculates adjusted time as the existing generated `raw_completion_ms + 2000 * mistake_count` column and calculates score with the immutable benchmark values copied to the attempt. Stage scores are stored to two decimal places. `reflex_final_scores` stores the six-stage total and an eight-decimal normalized result (`total / 6`). The original integer `scores.points` table and original `leaderboard` view are preserved for existing consumers; a legacy integer REFLEX projection is written for compatibility. The official app reads the new precise views.

`reflex_leaderboard_precise` inherits the REFLEX database ranking: total points, combined adjusted time, total mistakes, Stage 06 score, then shared rank. It keeps incomplete players in a separate In Progress section. The overall `leaderboard_precise` substitutes the precise REFLEX normalized score for the legacy integer row while retaining existing integer scores for other JAGS games.

## RPCs and data exposure

New player RPCs:

- `reflex_get_stage_state(stage)` returns the authenticated player's current stage status, active attempt, current challenge prompt, progress, mistakes, and recovery status.
- `reflex_start_stage_attempt(stage, start_request_id)` performs locked, idempotent attempt creation.
- `reflex_stage_action(attempt_id, event_id, action)` validates one server-timed stage input, records an idempotent event, advances authoritative state, and finalizes/scorers the attempt when complete.
- `reflex_admin_get_stage_audit(attempt_id)` is admin-checked and returns the attempt seed/challenge plus ordered accepted events for review.
- `reflex_admin_get_calibration_reviews(set_id)` and `reflex_admin_record_calibration_review(...)` are admin-checked. Each review binds a SHA-256 evidence reference and review metadata to a hash of that stage's exact benchmark row. A later benchmark edit makes that review stale. `reflex_admin_launch()` requires six current approved reviews.
- Organiser-approved recovery pause windows remain in `reflex_recovery_requests` with server request/resolution timestamps and the existing audit record. A before-update trigger subtracts only approved-resume intervals and recomputes the authoritative score for Stages 02–06.

Existing RLS denies browser table access. Stage challenge payloads and runtime data have no authenticated/anonymous grants. The replacement `reflex_get_state()` preserves the Stage 01 response and removes the legacy `config` field for Stages 02–06, which otherwise would expose private challenge payloads. Helper and trigger functions have explicit PUBLIC/anon/authenticated execution revocations; only the player RPCs and leaderboard views receive client grants.

## Tests and commands

Run:

```powershell
npm.cmd run test:reflex
npm.cmd run build
# After migrations 001-022 and timestamped 20261231220659/20270101010653 migrations are applied to a disposable local/staging DB:
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/022_reflex_stage_contract.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/023_reflex_launch_gate_contract.sql
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/024_reflex_approved_recovery_pause_contract.sql
```

`test:reflex` exercises the existing Quick Trigger rule/scoring mirror and the new stage catalog. The SQL contract file checks deterministic generated challenge structures and privilege/RLS contracts. The production Vite build verifies JSX/module compilation. The new SQL RPC paths have not been runtime-tested in this environment because no disposable local PostgreSQL/Supabase runtime is available. A Supabase local stack or isolated staging project is required before launch for SQL migration, RPC, concurrency, RLS, event replay, recovery, and end-to-end tests.

Required integration tests before launch:

1. Apply migrations 001–022 and timestamped migrations 20261231220659 and 20270101010653 to a disposable database and test migration rollback/forward behavior.
2. Exercise each stage's exact round count, mistake behavior, server timing, scoring, both attempts, and selected best result.
3. Test duplicate IDs with same and altered payloads, stale round IDs, concurrent attempts, stage skip, table reads/writes, and every SECURITY DEFINER grant as anon/authenticated/admin.
4. Verify Stage 05 refresh during every symbol/blank phase and repeated memory-next requests; verify there is no second full-sequence preview.
5. Verify deterministic Dodge generation has a valid route and wrong input yields a different seed/retry route at the same tier.
6. Verify pending recovery blocks progression and admin resume/recredit/deny paths, including active-time subtraction only for approved resume, same-slot recredit, and audit rows.
7. Verify exact normalized scores and both leaderboard views, including tied and incomplete players, then run all existing game/auth/dashboard regression tests.

## Benchmark calibration and release gate

No benchmark numbers or calibration approvals are seeded in migrations 022 and `20261231220659_reflex_calibration_launch_gate.sql`. The application remains unavailable for official play until the current benchmark set has valid Gold/cutoff rows and current, approved evidence reviews for all six stages, then an administrator launches the competition. The database review metadata binds approvals to exact benchmark values. Evidence still requires genuine collection and organiser judgment; metadata cannot prove that submitted evidence is genuine. Existing deployment state and real calibration evidence were not available here.

Calibration must collect genuine attempts on budget/mid/high Android phones, iPhones, desktop browsers (if supported), and 60/90/120 Hz screens. Keep device, OS/browser, display rate, input type, network RTT/loss, accessibility setup, raw time, mistakes and adjusted time. A proposed minimum is 30 independent participants per major device class, both attempts per stage, with additional samples in the poor/typical network strata. Analyse per-player paired attempts rather than counting them as independent participants. Inspect percentile distributions, outliers, variance by device/network, and any systematic disadvantage. Choose Gold/cutoff from the observed adjusted-time distribution, document the chosen rule and evidence, and obtain organiser review. Do not use synthetic simulations as participant data. Create a new benchmark set and lock it before launch; never edit an active set.

## Deployment and rollback preparation

1. Use a disposable Supabase local/staging database. Review migration history, then apply 022 followed by `20261231220659_reflex_calibration_launch_gate.sql` and `20270101010653_reflex_approved_recovery_pause.sql`. Do not point development commands at production. Since deployed history is unavailable, first confirm whether migration 022 has already been applied; use a reviewed forward migration if it has.
2. Run database tests, then deploy SQL/RPC/views and verify grants/RLS using anon, authenticated player, and admin test identities.
3. Confirm environment values `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (or publishable key), and any existing Turnstile key are configured in Vercel. Never put a service-role key in Vite variables.
4. Deploy the Vercel build after the database migration. Verify SPA deep links for `/reflex`, `/reflex/stages`, and `/reflex/stage/2` through `/reflex/stage/6`, plus login/dashboard/leaderboard.
5. Run staging smoke tests before benchmark lock and again after launch configuration. Do not launch until the public-launch checklist in the project brief is complete.

Migration 022 is additive. If deployment must be rolled back, first route players away from new stage paths and restore the prior frontend bundle; keep the additive tables and audit data. Do not drop attempts, recovery rows, or benchmark snapshots. A database rollback requires a separately reviewed forward migration, not deleting competition records.

## Performance and unresolved fairness/security risks

The production build now lazy-loads game, auth, dashboard, and REFLEX route components. The main app chunk is 427.60 kB raw / 124.05 kB gzip, down from 564.80 kB / 159.14 kB before route splitting, and no longer triggers Vite's 500 kB warning. REFLEX stage hub/play chunks are 4.22 kB / 1.76 kB and 13.97 kB / 4.90 kB. The homepage hero is served as a 153,850-byte WebP instead of preloading the 2,074,780-byte PNG (about 92.6% fewer bytes); the PNG remains the social preview asset. Physical-device rendering, memory, touch latency and browser compatibility have not been measured.

Server receipt timing is tamper-resistant but not latency-neutral. A slow uplink, client reconnect or request queue increases official time. Client event buffering preserves actions but does not grant a client-time score. This must be measured across network strata before choosing benchmarks. Database backward clock movement is detected; a forward jump cannot be distinguished reliably from a legitimate player pause without an independent trusted monotonic server clock. Repeated or suspicious action timing is auditable through the admin RPC, but bot detection is not proof of human input. No calibrated bot threshold or device-dependent cutoff has been invented.

The known `open_attempt.id` versus `attempt_id` mismatch remains in the frozen Stage 01 screen. The new stage screens use `attempt_id` from their dedicated RPC. The user decision on whether to make the field-only Stage 01 correction is still pending; it does not alter Quick Trigger rules, but it blocks verified end-to-end Stage 01 integration while left unresolved.

## Current readiness

- Implemented in source: Stages 02–06 UI/RPC paths, additive migration 022 and timestamped calibration launch gate, stage hub, precise score/view integration, admin recovery/calibration review UI, documentation, and Vercel deep-link rewrites.
- Tested: 24 REFLEX JavaScript tests pass; Vite production build passes with an existing >500 kB main-chunk warning.
- Not runtime verified: migration 022 and the calibration launch gate, SQL syntax/behavior, RLS, RPC concurrency, admin recredit/calibration review, and Supabase leaderboard queries.
- Not calibrated: all six benchmark sets; no values or fabricated test data were added.
- Not deployed or launched: no production migration, Vercel deployment, or public enablement was performed.
- Public launch status: **NOT READY** until SQL runtime/security tests, Stage 01 start/resume defect decision, genuine device/network calibration and approval, migration history review, and remaining regression tests are complete.
