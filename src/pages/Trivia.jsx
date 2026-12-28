import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { isSupabaseConfigured, supabase } from "../supabase";
import { useAuth } from "../contexts/AuthContext.jsx";

const CATEGORIES = ["General knowledge", "Technology", "Sports", "Geography", "Logic"];
const LETTERS = "ABCD";

function fmt(sec) {
  const value = Math.max(0, Math.floor(sec));
  const m = Math.floor(value / 60);
  const s = value % 60;
  return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
}

function TriviaShell({ children, onSignOut, profile }) {
  return <div className="app-shell">
    <header className="topbar">
      <Link to="/" className="brand"><span className="brand-mark">JG</span><span>JOHNAYO <b>GAMES</b></span></Link>
      <nav aria-label="Main navigation">
        <a href="/#format">FORMAT</a>
        <a href="/games.html">GAMES</a>
        <a href="/about.html">ABOUT</a>
        <Link to="/leaderboard" className="nav-login">LEADERBOARD</Link>
        <button type="button" onClick={onSignOut} className="nav-cta">SIGN OUT <ArrowRight size={14}/></button>
      </nav>
    </header>
    <main>
      <section className="hero">
        <div className="hero-noise"></div>
        <div className="hero-copy">
          <div className="eyebrow"><span className="live-dot"></span> ARENA 01 / INDIVIDUAL</div>
          <h1>TRIVIA</h1>
          <p className="hero-sub">Knowledge, logic and quick thinking.</p>
          <p className="hero-body">Put your general knowledge and reasoning to the test. Answer under pressure, climb the table, and earn verified points for Season 01.</p>
          <div className="hero-actions">
            <a className="button button-red" href="#build">THE FIRST 20</a>
            <a className="button button-ghost" href="/games.html">ALL SIX GAMES</a>
          </div>
          <div className="hero-meta"><span>INDIVIDUAL</span><span>ARENA 01 OF 06</span></div>
        </div>
        <div className="hero-side">
          <div className="season-stamp"><span>ARENA</span><strong>01</strong><span>TRIVIA</span></div>
          <div className="vertical-label">THE ARENA IS OPEN</div>
        </div>
        <div className="hero-bottom"><span>01 / 06 - TRIVIA</span><span><a href="/games.html">BACK TO GAMES</a></span></div>
      </section>
      <section className="stats-strip">
        <div><strong>20</strong><span>QUESTIONS</span></div>
        <div><strong>20</strong><span>POSSIBLE POINTS</span></div>
        <div><strong>15</strong><span>MINUTE TIMER</span></div>
        <div><strong>01</strong><span>ATTEMPT PER PLAYER</span></div>
      </section>
      <section className="quiz-section" id="build">
        <div className="section-kicker">ARENA 01 / THE FIRST 20</div>
        <div className="quiz-wrap">
          <div className="quiz-who">Signed in as <strong>{profile?.display_name || profile?.full_name}</strong>{profile?.username ? " (@" + profile.username + ")" : ""}</div>
          {children}
        </div>
      </section>
    </main>
    <footer><span>JOHNAYO GAMES <b>SEASON 01</b></span><span>DIFFERENT LOCATIONS. ONE LEADERBOARD.</span></footer>
  </div>;
}

function normalizeSavedAnswers(raw, count = 20) {
  const next = Array(count).fill(null);
  if (!Array.isArray(raw)) return next;
  for (let i = 0; i < count; i++) {
    const val = raw[i];
    if (Number.isInteger(val) && val >= 0 && val <= 3) next[i] = val;
  }
  return next;
}

function firstUnansweredIndex(ans) {
  const idx = ans.findIndex(a => a === null);
  return idx === -1 ? Math.max(0, ans.length - 1) : idx;
}

export default function Trivia() {
  const { profile, signOut } = useAuth();
  const navigate = useNavigate();
  const [phase, setPhase] = useState("loading");
  const [error, setError] = useState("");
  const [eligibility, setEligibility] = useState(null);
  const [questions, setQuestions] = useState([]);
  const [expiresAt, setExpiresAt] = useState(null);
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState(Array(20).fill(null));
  const [remaining, setRemaining] = useState(900);
  const [locked, setLocked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savingAnswer, setSavingAnswer] = useState(false);
  const [answerError, setAnswerError] = useState("");
  const [result, setResult] = useState(null);
  const answersRef = useRef(Array(20).fill(null));
  const finishedRef = useRef(false);

  function applyAttemptState(data) {
    const nextQuestions = data?.questions || [];
    const restored = normalizeSavedAnswers(data?.answers, nextQuestions.length || 20);
    setQuestions(nextQuestions);
    answersRef.current = restored;
    setAnswers(restored);
    setIndex(firstUnansweredIndex(restored));
  }

  useEffect(() => {
    let active = true;
    async function load() {
      if (!supabase || !isSupabaseConfigured) {
        if (active) { setError("Supabase is not connected yet."); setPhase("error"); }
        return;
      }
      const { data, error: rpcError } = await supabase.rpc("get_trivia_eligibility");
      if (!active) return;
      if (rpcError) { setError(rpcError.message); setPhase("error"); return; }
      setEligibility(data);
      if (data?.status === "completed") {
        setResult(data);
        setPhase("results");
      } else {
        if (data?.status === "in_progress") {
          applyAttemptState(data);
        }
        setPhase("intro");
      }
    }
    load();
    return () => { active = false; };
  }, []);

  async function handleSignOut() {
    await signOut();
    navigate("/login", { replace: true });
  }

  async function startQuiz() {
    if (locked) return;
    setError("");
    setAnswerError("");
    setSaving(true);
    const { data, error: rpcError } = await supabase.rpc("start_trivia_attempt");
    setSaving(false);
    if (rpcError) { setError(rpcError.message); setPhase("error"); return; }
    if (data?.status === "completed") {
      setResult(data);
      setPhase("results");
      return;
    }
    applyAttemptState(data);
    setExpiresAt(data?.expires_at);
    setRemaining(data?.remaining_seconds ?? 900);
    finishedRef.current = false;
    setLocked(false);
    setPhase("playing");
  }

  async function finishQuiz() {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setLocked(true);
    setPhase("results");
    setResult(null);
    const payload = answersRef.current.map(a => a === null ? -1 : a);
    const { data, error: rpcError } = await supabase.rpc("submit_trivia_score", { p_answers: payload });
    if (rpcError) {
      setError("Score not saved: " + rpcError.message);
      return;
    }
    setResult(data);
  }

  useEffect(() => {
    if (phase !== "playing" || !expiresAt) return;
    function tick() {
      const left = Math.max(0, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 1000));
      setRemaining(left);
      if (left === 0 && !finishedRef.current) finishQuiz();
    }
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [phase, expiresAt]);

  async function choose(idx) {
    if (locked || savingAnswer || answersRef.current[index] !== null) return;
    setAnswerError("");
    setSavingAnswer(true);
    const { data, error: rpcError } = await supabase.rpc("save_trivia_answer", {
      p_index: index + 1,
      p_answer: idx
    });
    setSavingAnswer(false);
    if (rpcError) {
      setAnswerError(rpcError.message || "Your answer could not be saved. Check your connection and try again.");
      return;
    }
    if (data?.status === "completed") {
      finishedRef.current = true;
      setLocked(true);
      setResult(data);
      setPhase("results");
      return;
    }
    const next = [...answersRef.current];
    next[index] = Number.isInteger(data?.answer) ? data.answer : idx;
    answersRef.current = next;
    setAnswers(next);
  }

  const renderIntro = () => {
    const completed = eligibility?.status === "completed";
    const inProgress = eligibility?.status === "in_progress";
    return <div className="quiz-panel">
      <div className="section-kicker">ARENA 01 / THE FIRST 20</div>
      <h2>THE FIRST<br/><em>20.</em></h2>
      <p className="hero-body">Twenty questions across five categories. Fifteen minutes on the clock. One attempt per player.</p>
      <ul className="quiz-rules">
        <li>20 questions, 20 possible points &mdash; one point per correct answer.</li>
        <li>15-minute timer. When it hits zero, the quiz submits automatically.</li>
        <li>One attempt per player. Your result is recorded and cannot be retaken.</li>
        <li>Automatic scoring as soon as you answer &mdash; no manual grading.</li>
        <li>Categories: general knowledge, technology, sports, geography and logic.</li>
      </ul>
      {completed
        ? <div className="quiz-alert">You have already completed your attempt. Recorded score: <strong>{eligibility.score} / 20</strong>.</div>
        : <div className="quiz-nav">
            <button className="button button-red" type="button" onClick={startQuiz} disabled={saving}>
              {saving ? "PREPARING..." : inProgress ? "RESUME THE FIRST 20" : "START THE FIRST 20"}
            </button>
          </div>}
      {error && <div className="quiz-alert">{error}</div>}
    </div>;
  };

  const renderQuestion = () => {
    const item = questions[index];
    if (!item) return <div className="quiz-panel"><div className="quiz-alert">Questions are unavailable. Please refresh the page.</div></div>;
    const answered = answers[index] !== null;
    const progress = (index / questions.length) * 100;
    return <div className="quiz-panel">
      <div className="quiz-top">
        <span>QUESTION {index + 1} OF {questions.length}</span>
        <span className={"quiz-timer " + (remaining <= 120 ? "low" : "")} id="quiz-timer">{fmt(remaining)}</span>
      </div>
      <div className="quiz-progress"><div className="quiz-progress-bar" style={{ width: progress + "%" }}></div></div>
      <div className="quiz-category">{item.category}</div>
      <h2 className="quiz-question">{item.question}</h2>
      <div className="quiz-options">
        {item.options.map((opt, idx) => (
          <button
            type="button"
            key={idx}
            className={"quiz-option" + (answers[index] === idx ? " chosen" : "")}
            onClick={() => choose(idx)}
            disabled={answered || savingAnswer || locked}
          >
            <span className="opt-key">{LETTERS[idx]}</span><span>{opt}</span>
          </button>
        ))}
      </div>
      <div className="quiz-feedback" id="quiz-feedback">
        {answerError || (savingAnswer ? "Saving your answer..." : answered ? "Answer saved. Confirm to move on." : "")}
      </div>
      <div className="quiz-nav">
        <button
          type="button"
          className="button button-red"
          id="next-btn"
          disabled={!answered || savingAnswer || locked}
          onClick={() => {
            if (index === questions.length - 1) finishQuiz();
            else { setIndex(index + 1); setAnswerError(""); }
          }}
        >
          {index === questions.length - 1 ? "FINISH QUIZ" : "NEXT QUESTION"}
        </button>
      </div>
    </div>;
  };

  const renderResults = () => {
    const breakdown = result?.breakdown || {};
    return <div className="quiz-panel quiz-result">
      <div className="section-kicker">ARENA 01 / ATTEMPT COMPLETE</div>
      <h2>YOUR<br/><em>SCORE.</em></h2>
      <div className="quiz-score">{result?.score ?? "--"}<span> / 20</span></div>
      <p className={result ? "quiz-saved" : "hero-body"} style={{ margin: "0 auto" }} id="quiz-status">
        {result ? "Your score has been saved to the Season 01 leaderboard." : "Saving your score..."}
      </p>
      {error && <div className="quiz-alert">{error}</div>}
      <div className="quiz-breakdown">
        {CATEGORIES.map(cat => (
          <div key={cat}><strong>{breakdown[cat] ?? 0}/4</strong><span>{cat.toUpperCase()}</span></div>
        ))}
      </div>
      <div className="quiz-nav" style={{ justifyContent: "center" }}>
        <Link className="button button-ghost" to="/player/dashboard">BACK TO DASHBOARD</Link>
      </div>
    </div>;
  };

  return <TriviaShell profile={profile} onSignOut={handleSignOut}>
    {phase === "loading" && <div className="quiz-panel"><p className="hero-body">Loading your attempt...</p></div>}
    {phase === "error" && <div className="quiz-panel"><div className="quiz-alert">{error || "Something went wrong."}</div></div>}
    {phase === "intro" && renderIntro()}
    {phase === "playing" && renderQuestion()}
    {phase === "results" && renderResults()}
  </TriviaShell>;
}
