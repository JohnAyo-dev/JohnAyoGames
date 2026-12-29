import { useCallback, useEffect, useRef, useState } from "react";
import { useAuth } from "../contexts/AuthContext.jsx";
import { getWordsmithAdapter } from "../wordsmith/adapters/index.js";
import WordsmithShell from "../wordsmith/components/WordsmithShell.jsx";
import Instructions from "../wordsmith/components/Instructions.jsx";
import ActiveGame from "../wordsmith/components/ActiveGame.jsx";
import ResultsPanel from "../wordsmith/components/ResultsPanel.jsx";
import "../wordsmith/wordsmith.css";

const RESYNC_MS = 30000;

export default function WordsmithPage() {
  const { profile } = useAuth();
  const [adapter, setAdapter] = useState(null);
  const [view, setView] = useState(null);
  const [syncedAt, setSyncedAt] = useState(0);
  const [phase, setPhase] = useState("loading"); // loading | ready | error
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());
  const inFlight = useRef(false);
  const lastExpiryRefresh = useRef(0);

  // Load the adapter once.
  useEffect(() => {
    let alive = true;
    getWordsmithAdapter()
      .then((a) => { if (alive) setAdapter(a); })
      .catch((e) => { if (alive) { setError(e.message); setPhase("error"); } });
    return () => { alive = false; };
  }, []);

  // Read the server state. The server decides time, scores and mode changes.
  const refresh = useCallback(async () => {
    if (!adapter || inFlight.current) return;
    inFlight.current = true;
    try {
      const next = await adapter.getState();
      setView(next);
      setSyncedAt(Date.now());
      setPhase("ready");
      setError("");
    } catch (e) {
      setError(e.message);
      setPhase("error");
    } finally {
      inFlight.current = false;
    }
  }, [adapter]);

  useEffect(() => { if (adapter) refresh(); }, [adapter, refresh]);

  // Local countdown display. The server clock is the authority.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, []);

  // Resync periodically and when the player returns to the tab.
  useEffect(() => {
    if (!adapter) return undefined;
    const id = setInterval(refresh, RESYNC_MS);
    const onVisible = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [adapter, refresh]);

  const inProgress = view?.status === "in_progress";
  const remaining = inProgress ? Math.max(0, view.remaining_seconds - (now - syncedAt) / 1000) : 0;

  // When a mode's clock runs out, ask the server to close it and move on.
  useEffect(() => {
    if (!inProgress || remaining > 0) return;
    if (Date.now() - lastExpiryRefresh.current < 2000) return;
    lastExpiryRefresh.current = Date.now();
    refresh();
  }, [inProgress, remaining, refresh]);

  // Every player action goes to the server, then the page re-reads the state.
  const act = useCallback(async (fn) => {
    if (!adapter || busy) return undefined;
    setBusy(true);
    setError("");
    let result;
    let failure = "";
    try {
      result = await fn(adapter);
    } catch (e) {
      failure = e.message;
    } finally {
      setBusy(false);
    }
    await refresh();
    // The refresh clears errors, so show the action's own message again afterwards.
    if (failure) setError(failure);
    return result;
  }, [adapter, busy, refresh]);

  const actions = {
    onStart: () => act((a) => a.start()),
    onAnswer: (questionId, text) => act((a) => a.submitAnswer(questionId, text)),
    onGuess: (questionId, guess) => act((a) => a.submitGuess(questionId, guess)),
    onHint: (questionId) => act((a) => a.useHint(questionId)),
    onFinish: () => act((a) => a.finishMode()),
  };

  const devMode = adapter?.kind === "mock";

  if (phase === "loading") {
    return <WordsmithShell devMode={devMode}><div className="ws-panel" role="status">Loading The Word Smith...</div></WordsmithShell>;
  }

  if (phase === "error" && !view) {
    return (
      <WordsmithShell devMode={devMode}>
        <div className="ws-panel">
          <div className="alert error" role="alert">{error || "The Word Smith could not be loaded."}</div>
          <button className="button button-red" type="button" onClick={refresh}>TRY AGAIN</button>
        </div>
      </WordsmithShell>
    );
  }

  return (
    <WordsmithShell devMode={devMode}>
      {profile && <p className="ws-signed">Signed in as <strong>{profile.display_name || profile.full_name}</strong>{profile.username ? ` (@${profile.username})` : ""}</p>}
      {view.status === "not_started" && <Instructions onStart={actions.onStart} busy={busy} error={error} />}
      {view.status === "in_progress" && (
        <ActiveGame
          view={view}
          remaining={remaining}
          busy={busy}
          error={error}
          onAnswer={actions.onAnswer}
          onGuess={actions.onGuess}
          onHint={actions.onHint}
          onFinish={actions.onFinish}
        />
      )}
      {view.status === "completed" && <ResultsPanel view={view} />}
    </WordsmithShell>
  );
}
