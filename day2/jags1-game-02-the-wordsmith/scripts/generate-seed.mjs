import { readFileSync, writeFileSync } from "fs";
import { resolve, dirname } from "path";
import { fileURLToPath } from "url";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "..");
const bank = JSON.parse(readFileSync(resolve(root, "config/questions.json"), "utf8"));
const migrationPath = resolve(root, "database/migrations/017_wordsmith.sql");

const esc = value => "'" + String(value).replace(/'/g, "''") + "'";
const arr = values => values.length
  ? "array[" + values.map(esc).join(", ") + "]::text[]"
  : "'{}'::text[]";

const rows = bank.questions.map(q => {
  const { points, hintDeduction } = bank.difficultyPoints[q.difficulty];
  return `  (${q.mode}, ${q.position}, ${esc(q.difficulty)}, ${esc(q.prompt)}, ${esc(q.answer)}, ${arr(q.alternatives || [])}, ${points}, ${esc(q.hint)}, ${hintDeduction})`;
});

const block = [
  "-- 13) Seed: 30 tasks (5 per mode: 2 easy, 2 medium, 1 hard).",
  "insert into public.wordsmith_questions (mode, position, difficulty, prompt, answer, alternatives, points, hint, hint_deduction)",
  "values",
  rows.join(",\n"),
  "on conflict (mode, position) do update",
  "set difficulty = excluded.difficulty, prompt = excluded.prompt, answer = excluded.answer,",
  "    alternatives = excluded.alternatives, points = excluded.points, hint = excluded.hint,",
  "    hint_deduction = excluded.hint_deduction;",
  "",
  "-- 14) Safety checks: fail the migration if the seed breaks the rules.",
  "do $$",
  "begin",
  "  if (select count(*) from public.wordsmith_questions) <> 30 then",
  "    raise exception 'Wordsmith seed must contain exactly 30 tasks.';",
  "  end if;",
  "  if exists (",
  "    select 1 from public.wordsmith_questions q",
  "    where q.mode = 2 and not exists (select 1 from public.wordsmith_guess_words g where g.word = lower(q.answer))",
  "  ) then",
  "    raise exception 'A Wordle answer is missing from wordsmith_guess_words.';",
  "  end if;",
  "  if (select count(*) from public.wordsmith_questions where difficulty = 'easy') <> 12",
  "     or (select count(*) from public.wordsmith_questions where difficulty = 'medium') <> 12",
  "     or (select count(*) from public.wordsmith_questions where difficulty = 'hard') <> 6 then",
  "    raise exception 'Difficulty mix must be 2 easy, 2 medium, 1 hard per mode.';",
  "  end if;",
  "  if (select sum(points) from public.wordsmith_questions) <> 1050 then",
  "    raise exception 'Internal score distribution must total 1050.';",
  "  end if;",
  "end $$;",
  ""
].join("\n");

const sql = readFileSync(migrationPath, "utf8");
const marker = "-- 13) Seed:";
const idx = sql.indexOf(marker);
if (idx === -1) throw new Error("Seed marker not found in migration.");
writeFileSync(migrationPath, sql.slice(0, idx) + block, "utf8");
console.log(`Updated seed block in ${migrationPath} (${rows.length} questions).`);
