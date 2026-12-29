# Wordsmith development kit (NOT for deployment)

This kit contains development-only files. It includes the answer bank, so it must never be deployed or added to the production project.

## What is in it
- `src/wordsmith/adapters/mockAdapter.js`: the development mock. It follows the database rules and returns the same shapes as the live functions.
- `src/wordsmith/dev/mockBank.js`: the 30 tasks with answers, plus the 12,653 allowed Wordle guesses. Generated from `question_bank.json`.
- `src/dev/wordsmith-dev.jsx` and `wordsmith-dev.html`: a harness that shows the Wordsmith page without signing in.
- `src/wordsmith/tests/`: display-logic and mock-rule tests (18 tests).
- `db/contract.test.mjs`: runs the real migration on a stub of the database and checks parameter names and response fields (5 tests).
- `db/stub_schema.sql`, `migration/017_wordsmith.sql`: the stub schema and the migration under test.
- `e2e_wordsmith.py`: browser test on a phone-sized screen (21 checks).

## How to use it
1. Copy these files into a copy of the JAGS1 project (never the production copy).
2. Run the unit tests: `node --test src/wordsmith/tests/logic.test.js src/wordsmith/tests/mock.test.js`
3. Run the database contract: `npm install @electric-sql/pglite && node --test db/contract.test.mjs`
4. Start the dev server: `npx vite --configLoader native --port 5173`
5. Run the browser test with Python Playwright and Chromium: `python3 e2e_wordsmith.py`

Dev builds use the mock by default. Set `VITE_WORDSMITH_ADAPTER=supabase` to use the live adapter instead.

## Why it is separate
The production project must not contain answers. Production builds never load the mock, and the production build has been checked for answer text.
