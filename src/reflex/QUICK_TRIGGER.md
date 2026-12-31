# REFLEX Stage 01: Quick Trigger

## Player-facing mechanics

- The player responds to eight signals, one at a time.
- Each round is armed by the player. The signal follows a server-generated foreperiod from 1,000 to 3,000 ms.
- The player taps the target after the signal appears. A trusted primary-pointer tap before the signal is a false start and adds one mistake.
- A false start has a 600 ms lockout before the player can arm again. The round is still unfinished and must be completed.
- After the eighth valid signal tap, the server classifies the event log and records the official result.

## Timing and scoring

- Raw time begins at the first accepted arm and ends at the eighth valid tap.
- Adjusted time is raw time plus 2,000 ms per false start.
- The server calculates the attempt score from the immutable benchmark snapshot on the attempt. The faster adjusted time from the two official attempts becomes the stage result.
- Gold and cutoff benchmarks remain unset until calibration against representative devices. Competition launch is blocked until all six stages have benchmark values.

## Reliability and integrity

- The server creates the attempt and random seed, generates each foreperiod, validates the event sequence, calculates mistakes and score, and enforces stage and attempt limits.
- The browser writes events as they happen and reloads authoritative progress after refresh. Returning after an interrupted round allows the player to resume that round with a new server-issued arm.
- Visible inactivity is warned at 45 seconds and can fail an attempt after 60 seconds. The server also enforces a 30-minute wall limit.
- Hidden-tab events pause the current round for a controlled resume. Technical recovery requests are recorded for organiser review; the browser cannot grant replacement attempts.
- Event anomalies can be flagged for review. A flag does not automatically erase the attempt or assign a zero score.

## Launch checklist

Validate signal scheduling, event recovery, pointer handling and the 30 ms signal-spacing tolerance on representative Android, iOS and desktop browsers. Use the resulting device data to calibrate Stage 01 benchmarks. Do not publish REFLEX until all six approved stages have complete benchmark sets.
