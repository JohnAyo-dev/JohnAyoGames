import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Activity, ArrowRight, Bell, Check, ChevronRight, ClipboardList, Gamepad2,
  LayoutDashboard, LogOut, RefreshCw, Search, Shield, Trophy, Users, X, Pencil
} from "lucide-react";
import { supabase } from "../../lib/supabase.js";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { rosterFor } from "../../roster.js";
import { AdminTableSkeleton } from "../../components/common/LoadingSkeletons.jsx";

const PLAYER_FIELDS = "id,player_id,full_name,display_name,username,role,status,must_change_password,created_at";
const SECTIONS = [
  ["overview", "Overview", LayoutDashboard],
  ["players", "Players", Users],
  ["challenges", "Challenges", Gamepad2],
  ["draw-prompts", "Draw prompts", Pencil],
  ["submissions", "Submissions", ClipboardList],
  ["scores", "Score audit", Trophy],
  ["reflex", "REFLEX recovery", Activity],
  ["announcements", "Announcements", Bell]
];
const EMPTY_CHALLENGE = {
  id: "", slug: "", title: "", category: "Trivia", description: "", day_number: "1",
  status: "draft", max_points: "20", opens_at: "", closes_at: ""
};

function formatDate(value) {
  if (!value) return "Not set";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

function toDateInput(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function toIsoOrNull(value) {
  return value ? new Date(value).toISOString() : null;
}

function statusLabel(status) {
  return String(status || "unknown").replaceAll("_", " ");
}

function errorMessage(error) {
  return error?.message || "Something went wrong. Please try again.";
}

export default function AdminDashboard() {
  const { profile, signOut } = useAuth();
  const navigate = useNavigate();
  const [section, setSection] = useState("overview");
  const [data, setData] = useState({ players: [], games: [], submissions: [], scores: [], audit: [], announcements: [] });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [dataErrors, setDataErrors] = useState({});
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [temporaryPassword, setTemporaryPassword] = useState("");

  const loadData = useCallback(async ({ quiet = false } = {}) => {
    if (!supabase) {
      setDataErrors({ all: "Supabase is not configured for this app." });
      setLoading(false);
      return;
    }
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setDataErrors({});
    const requests = await Promise.all([
      supabase.from("profiles").select(PLAYER_FIELDS).order("created_at", { ascending: true }),
      supabase.from("games").select("id,slug,title,category,description,day_number,status,opens_at,closes_at,max_points,config,created_at").order("day_number", { ascending: true }),
      supabase.from("submissions").select("id,game_id,player_id,payload,evidence_path,status,submitted_at,reviewed_by,reviewed_at,feedback").order("submitted_at", { ascending: false }).limit(200),
      supabase.from("scores").select("id,game_id,player_id,points,placement,verified_by,verified_at,notes,created_at").order("verified_at", { ascending: false }),
      supabase.from("score_audit_logs").select("id,player_id,game_id,previous_points,new_points,changed_by,reason,created_at").order("created_at", { ascending: false }).limit(100),
      supabase.from("announcements").select("id,title,body,published,created_at").order("created_at", { ascending: false })
    ]);
    const keys = ["players", "games", "submissions", "scores", "audit", "announcements"];
    const nextData = {};
    const nextErrors = {};
    requests.forEach((result, index) => {
      const key = keys[index];
      if (result.error) nextErrors[key] = result.error.message;
      else nextData[key] = result.data || [];
    });
    setData(current => ({ ...current, ...nextData }));
    setDataErrors(nextErrors);
    setLoading(false);
    setRefreshing(false);
  }, []);

  useEffect(() => { void loadData(); }, [loadData]);

  const playerById = useMemo(() => new Map(data.players.map(player => [player.id, player])), [data.players]);
  const gameById = useMemo(() => new Map(data.games.map(game => [game.id, game])), [data.games]);
  const pendingSubmissions = data.submissions.filter(item => ["submitted", "under_review"].includes(item.status));
  const verifiedScores = data.scores.filter(score => score.verified_at);
  const totals = {
    players: data.players.filter(item => item.role === "player").length,
    activePlayers: data.players.filter(item => item.role === "player" && item.status === "active").length,
    suspendedPlayers: data.players.filter(item => item.role === "player" && item.status === "suspended").length,
    liveChallenges: data.games.filter(item => item.status === "published").length,
    pending: pendingSubmissions.length,
    points: verifiedScores.reduce((sum, item) => sum + Number(item.points || 0), 0)
  };

  async function handleSignOut() {
    await signOut();
    navigate("/login", { replace: true });
  }

  async function callPlayerAdmin(body) {
    setBusy(true);
    setActionError("");
    setNotice("");
    setTemporaryPassword("");
    try {
      const { data: result, error } = await supabase.functions.invoke("admin-players", { body });
      if (error) {
        let message = error.message;
        if (error.context instanceof Response) {
          const response = await error.context.clone().json().catch(() => null);
          message = response?.error || message;
        }
        throw new Error(message || "The account action failed.");
      }
      if (result?.error) throw new Error(result.error);
      return result;
    } finally {
      setBusy(false);
    }
  }

  async function changePlayerStatus(player, status) {
    try {
      await callPlayerAdmin({ action: "set_status", player_id: player.id, status });
      setNotice(`${player.username} is now ${status}.`);
      await loadData({ quiet: true });
    } catch (error) { setActionError(errorMessage(error)); }
  }

  async function resetPlayerPassword(player) {
    try {
      const result = await callPlayerAdmin({ action: "reset_password", player_id: player.id });
      setTemporaryPassword(result?.temporary_password || "");
      setNotice(`A one-time password was created for @${player.username}.`);
      await loadData({ quiet: true });
    } catch (error) { setActionError(errorMessage(error)); }
  }

  async function updatePlayer(playerId, values) {
    const result = await callPlayerAdmin({ action: "update_profile", player_id: playerId, ...values });
    if (result?.success) {
      setNotice("Player profile updated.");
      await loadData({ quiet: true });
    }
  }

  async function invitePlayer(values) {
    const result = await callPlayerAdmin({ action: "create", ...values });
    const player = result?.player;
    setNotice(player ? `Invitation sent to ${player.username} · ${player.player_id}.` : "Invitation sent.");
    await loadData({ quiet: true });
    return result;
  }

  async function addPlayer(values) {
    const result = await callPlayerAdmin({ action: "create_direct", ...values });
    const player = result?.player;
    setNotice(player ? `Player added: ${player.username} · ${player.player_id}.` : "Player added.");
    await loadData({ quiet: true });
    return result;
  }

  async function saveChallenge(values) {
    setBusy(true); setActionError(""); setNotice("");
    try {
      const payload = {
        slug: values.slug || values.title.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, ""),
        title: values.title.trim(), category: values.category.trim(), description: values.description.trim(),
        day_number: Number(values.day_number), status: values.status, max_points: Number(values.max_points),
        opens_at: toIsoOrNull(values.opens_at), closes_at: toIsoOrNull(values.closes_at), config: values.config || {}
      };
      const query = values.id
        ? supabase.from("games").update(payload).eq("id", values.id)
        : supabase.from("games").insert(payload);
      const { error } = await query;
      if (error) throw error;
      setNotice(values.id ? "Challenge updated." : "Challenge created.");
      await loadData({ quiet: true });
    } catch (error) { setActionError(errorMessage(error)); throw error; }
    finally { setBusy(false); }
  }

  async function reviewSubmission(submission, values) {
    setBusy(true); setActionError(""); setNotice("");
    try {
      const { data: result, error } = await supabase.rpc("admin_review_submission", {
        p_submission_id: submission.id,
        p_status: values.status,
        p_points: values.status === "verified" ? Number(values.points) : null,
        p_feedback: values.feedback,
        p_reason: values.reason
      });
      if (error) throw error;
      if (!result?.success) throw new Error("The review was not saved.");
      setNotice(values.status === "verified" ? `Submission verified for ${playerById.get(submission.player_id)?.username || "player"}.` : "Submission review saved.");
      await loadData({ quiet: true });
    } catch (error) { setActionError(errorMessage(error)); throw error; }
    finally { setBusy(false); }
  }

  async function adjustScore(values) {
    setBusy(true); setActionError(""); setNotice("");
    try {
      const { data: result, error } = await supabase.rpc("admin_set_score", {
        p_player_id: values.player_id, p_game_id: values.game_id,
        p_points: Number(values.points), p_reason: values.reason.trim()
      });
      if (error) throw error;
      if (!result?.success) throw new Error("The score adjustment was not saved.");
      setNotice("Verified score saved and added to the audit trail.");
      await loadData({ quiet: true });
    } catch (error) { setActionError(errorMessage(error)); throw error; }
    finally { setBusy(false); }
  }

  async function saveAnnouncement(values) {
    setBusy(true); setActionError(""); setNotice("");
    try {
      const payload = { title: values.title.trim(), body: values.body.trim(), published: values.published };
      const query = values.id
        ? supabase.from("announcements").update(payload).eq("id", values.id)
        : supabase.from("announcements").insert(payload);
      const { error } = await query;
      if (error) throw error;
      setNotice(values.id ? "Announcement updated." : "Announcement created.");
      await loadData({ quiet: true });
    } catch (error) { setActionError(errorMessage(error)); throw error; }
    finally { setBusy(false); }
  }

  async function deleteAnnouncement(item) {
    if (!window.confirm(`Delete “${item.title}”? This cannot be undone.`)) return;
    setBusy(true); setActionError(""); setNotice("");
    try {
      const { error } = await supabase.from("announcements").delete().eq("id", item.id);
      if (error) throw error;
      setNotice("Announcement deleted.");
      await loadData({ quiet: true });
    } catch (error) { setActionError(errorMessage(error)); }
    finally { setBusy(false); }
  }

  const panelProps = { data, loading, busy, playerById, gameById, onInvitePlayer: invitePlayer, onAddPlayer: addPlayer, onUpdatePlayer: updatePlayer, onStatus: changePlayerStatus, onResetPassword: resetPlayerPassword, onSaveChallenge: saveChallenge, onReview: reviewSubmission, onAdjustScore: adjustScore, onSaveAnnouncement: saveAnnouncement, onDeleteAnnouncement: deleteAnnouncement };

  return <main className="admin-console">
    <header className="admin-console-topbar">
      <Link to="/" className="brand"><span className="brand-mark">JG</span><span>JOHNAYO <b>GAMES</b></span></Link>
      <div className="admin-console-user"><span><Shield size={14}/> ORGANISER</span><strong>{profile?.full_name || profile?.username}</strong><button type="button" onClick={handleSignOut}><LogOut size={15}/> SIGN OUT</button></div>
    </header>

    <div className="admin-console-heading">
      <div><div className="section-kicker">SEASON 01 / CONTROL CENTRE</div><h1>RUN THE<br/><em>CHAMPIONSHIP.</em></h1><p>Players, challenges, results and announcements in one place.</p></div>
      <div className="admin-console-id"><span>ADMIN ID</span><strong>{profile?.player_id || "ADMIN"}</strong><small>@{profile?.username}</small></div>
    </div>

    <div className="admin-console-actions"><span className="admin-sync-label"><i/> LIVE PROJECT DATA</span><button className="button button-ghost" type="button" onClick={() => loadData({ quiet: true })} disabled={refreshing || busy}><RefreshCw size={14} className={refreshing ? "admin-spin" : ""}/> {refreshing ? "REFRESHING" : "REFRESH DATA"}</button></div>
    {dataErrors.all && <div className="alert error" role="alert">{dataErrors.all}</div>}
    {Object.entries(dataErrors).filter(([key]) => key !== "all").map(([key, value]) => <div className="alert error admin-data-error" role="alert" key={key}><strong>{key.toUpperCase()} DATA:</strong> {value}</div>)}
    {actionError && <div className="alert error" role="alert">{actionError}</div>}
    {notice && <div className="alert success" role="status">{notice}</div>}
    {temporaryPassword && <div className="admin-temp-credential" role="status"><div><strong>ONE-TIME TEMPORARY PASSWORD</strong><span>{temporaryPassword}</span><small>Share it with the player through a private channel. They must change it when they sign in.</small></div><div className="admin-temp-actions"><button className="button button-ghost" type="button" onClick={async () => { try { await navigator.clipboard.writeText(temporaryPassword); setNotice("Copied. Share this password privately."); } catch { setActionError("Clipboard access was blocked. Select and copy the password manually."); } }}>COPY</button><button type="button" className="link-btn" onClick={() => setTemporaryPassword("")}>HIDE</button></div></div>}

    <div className="admin-console-layout">
      <nav className="admin-console-nav" aria-label="Administrator sections">{SECTIONS.map(([id, label, Icon]) => <button type="button" key={id} className={section === id ? "active" : ""} onClick={() => setSection(id)}><Icon size={16}/><span>{label}</span>{id === "submissions" && pendingSubmissions.length > 0 && <b>{pendingSubmissions.length}</b>}<ChevronRight size={14}/></button>)}</nav>
      <div className="admin-console-content">
        {section === "overview" && <OverviewPanel {...panelProps} totals={totals} onNavigate={setSection}/>}
        {section === "players" && <PlayersPanel {...panelProps}/>}
        {section === "challenges" && <ChallengesPanel {...panelProps}/>}
        {section === "draw-prompts" && <DrawPromptsPanel busy={busy}/>}
        {section === "submissions" && <SubmissionsPanel {...panelProps}/>}
        {section === "scores" && <ScoresPanel {...panelProps}/>}
        {section === "reflex" && <ReflexRecoveryPanel busy={busy} setBusy={setBusy} setActionError={setActionError} setNotice={setNotice}/>}
        {section === "announcements" && <AnnouncementsPanel {...panelProps}/>}
      </div>
    </div>
  </main>;
}

function ReflexRecoveryPanel({ busy, setBusy, setActionError, setNotice }) {
  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reason, setReason] = useState({});
  const [pendingId, setPendingId] = useState("");
  const [reviews, setReviews] = useState([]);
  const [reviewForm, setReviewForm] = useState({});

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    const { data, error: rpcError } = await supabase.rpc("reflex_admin_get_overview");
    if (rpcError) setError(rpcError.message || "REFLEX recovery queue could not be loaded.");
    else {
      setOverview(data);
      const setId = data?.competition?.benchmark_set_id;
      if (setId) {
        const { data: reviewRows, error: reviewError } = await supabase.rpc("reflex_admin_get_calibration_reviews", { p_set_id: setId });
        if (reviewError) setError(reviewError.message || "Calibration review history could not be loaded.");
        else setReviews(reviewRows || []);
      } else setReviews([]);
    }
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function resolve(request, decision) {
    const note = (reason[request.request_id] || "").trim();
    if (note.length < 3) {
      setError("Enter an audit reason of at least three characters before resolving this request.");
      return;
    }
    setBusy(true);
    setPendingId(request.request_id);
    setActionError("");
    setNotice("");
    setError("");
    try {
      const { data, error: rpcError } = await supabase.rpc("reflex_admin_resolve_recovery", {
        p_request_id: request.request_id,
        p_decision: decision,
        p_reason: note
      });
      if (rpcError) throw rpcError;
      if (!data?.ok) throw new Error("The recovery decision was not recorded.");
      setNotice(`REFLEX recovery ${decision.replaceAll("_", " ")} recorded.`);
      setReason(current => ({ ...current, [request.request_id]: "" }));
      await load();
    } catch (nextError) {
      setError(errorMessage(nextError));
    } finally {
      setPendingId("");
      setBusy(false);
    }
  }

  async function recordReview(benchmark) {
    const form = reviewForm[benchmark.stage] || {};
    let strata;
    try { strata = JSON.parse(form.deviceStrata || "[]"); }
    catch { setError("Device strata must be valid JSON, such as an array of device/network group objects."); return; }
    setBusy(true);
    setError("");
    try {
      const { error: rpcError } = await supabase.rpc("reflex_admin_record_calibration_review", {
        p_set_id: overview.competition.benchmark_set_id,
        p_stage: benchmark.stage,
        p_evidence_sha256: form.evidenceSha256 || "",
        p_evidence_reference: form.evidenceReference || "",
        p_sample_size: Number(form.sampleSize || 0),
        p_device_strata: strata,
        p_review_notes: form.notes || "",
        p_approved: Boolean(form.approved)
      });
      if (rpcError) throw rpcError;
      setNotice(`Stage ${String(benchmark.stage).padStart(2, "0")} calibration review recorded.`);
      await load();
    } catch (nextError) { setError(errorMessage(nextError)); }
    finally { setBusy(false); }
  }

  function editReview(stage, key, value) {
    setReviewForm(current => ({ ...current, [stage]: { ...current[stage], [key]: value } }));
  }

  return <section className="admin-workspace">
    <PanelTitle kicker="GAME 04 / AUDITABLE RECOVERY" title="REFLEX RECOVERY." description="Review technical failure requests. Each decision is validated and recorded by the database." action={<button className="button button-ghost" type="button" onClick={() => void load()} disabled={loading || busy}><RefreshCw size={14}/> REFRESH</button>}/>
    {error && <div className="alert error" role="alert">{error}</div>}
    {loading ? <AdminTableSkeleton/> : (overview?.pending_recoveries || []).length === 0 ? <EmptyMessage title="NO PENDING REQUESTS" text="New technical recovery requests will appear here."/> : <div className="admin-work-card admin-table-card"><div className="admin-card-heading"><div><span className="section-kicker">PLAYER REQUESTS</span><h2>RECOVERY QUEUE <small>{overview.pending_recoveries.length}</small></h2></div></div>
      <div className="reflex-admin-recovery-list">{overview.pending_recoveries.map(request => <article className="admin-work-card reflex-admin-recovery" key={request.request_id}>
        <div className="admin-card-heading"><div><span className="section-kicker">STAGE {String(request.stage).padStart(2, "0")} / ATTEMPT {request.attempt_number}</span><h3>@{request.username}</h3></div><time>{formatDate(request.requested_at)}</time></div>
        <p><strong>{statusLabel(request.category)}:</strong> {request.description}</p>
        <small>Server progress: {request.raw_progress_taps} rounds · {request.progress_mistakes} mistakes</small>
        <label>Resolution reason<textarea minLength={3} maxLength={500} value={reason[request.request_id] || ""} onChange={event => setReason(current => ({ ...current, [request.request_id]: event.target.value }))}/></label>
        <div className="admin-form-actions">
          <button className="button button-ghost" type="button" disabled={busy} onClick={() => void resolve(request, "approved_resume")}>APPROVE RESUME</button>
          <button className="button button-red" type="button" disabled={busy} onClick={() => void resolve(request, "approved_recredit")}>APPROVE RE-CREDIT</button>
          <button className="link-btn danger" type="button" disabled={busy} onClick={() => void resolve(request, "denied")}>DENY</button>
        </div>
        {pendingId === request.request_id && <p role="status">Saving audited decision…</p>}
      </article>)}</div>
    </div>}
    {!loading && <div className="admin-work-card admin-table-card reflex-calibration-admin"><div className="admin-card-heading"><div><span className="section-kicker">LAUNCH GATE / SELECTED BENCHMARK SET</span><h2>CALIBRATION EVIDENCE</h2></div></div>
      {!overview?.competition?.benchmark_set_id ? <p>No benchmark set is selected. Calibration cannot be reviewed yet.</p> : (() => {
        const selected = (overview.benchmark_sets || []).find(item => item.id === overview.competition.benchmark_set_id);
        return <div className="reflex-calibration-list">{Array.from({ length: 6 }, (_, index) => {
          const stage = index + 1;
          const benchmark = (selected?.benchmarks || []).find(item => Number(item.stage) === stage);
          const prior = reviews.find(item => Number(item.stage) === stage);
          const form = reviewForm[stage] || {};
          return <article className="admin-work-card reflex-admin-recovery" key={stage}>
            <div className="admin-card-heading"><div><span className="section-kicker">STAGE {String(stage).padStart(2, "0")}</span><h3>{benchmark ? `${Number(benchmark.gold_ms) / 1000}s gold · ${Number(benchmark.cutoff_ms) / 1000}s cutoff` : "Benchmark values not set"}</h3></div><StatusBadge status={prior ? (prior.current_benchmark ? (prior.approved ? "approved" : "rejected") : "stale") : "not reviewed"}/></div>
            {prior && <p>Latest review: {prior.sample_size} participants · {formatDate(prior.reviewed_at)} · evidence {prior.evidence_sha256}</p>}
            {benchmark && <>
              <label>Evidence SHA-256<input value={form.evidenceSha256 || ""} onChange={event => editReview(stage, "evidenceSha256", event.target.value)} maxLength={64} autoComplete="off"/></label>
              <label>Evidence reference<input value={form.evidenceReference || ""} onChange={event => editReview(stage, "evidenceReference", event.target.value)} maxLength={1000} placeholder="Restricted evidence file or report identifier"/></label>
              <label>Participant sample size<input type="number" min="1" value={form.sampleSize || ""} onChange={event => editReview(stage, "sampleSize", event.target.value)}/></label>
              <label>Device/network strata (JSON)<textarea rows="3" value={form.deviceStrata || ""} onChange={event => editReview(stage, "deviceStrata", event.target.value)} placeholder='[{"device":"...","network":"...","participants":0}]'/></label>
              <label>Review notes<textarea rows="3" minLength={3} maxLength={2000} value={form.notes || ""} onChange={event => editReview(stage, "notes", event.target.value)}/></label>
              <label className="admin-checkbox"><input type="checkbox" checked={Boolean(form.approved)} onChange={event => editReview(stage, "approved", event.target.checked)}/> Approve this evidence review</label>
              <button className="button button-ghost" type="button" disabled={busy} onClick={() => void recordReview(benchmark)}>RECORD APPEND-ONLY REVIEW</button>
            </>}
          </article>;
        })}</div>;
      })()}
      <p className="stage-footnote">Recording a review does not launch REFLEX. The database launch RPC checks that the latest approved evidence review matches the exact current benchmark values for all six stages.</p>
    </div>}
  </section>;
}

function OverviewPanel({ data, loading, totals, playerById, gameById, onNavigate }) {
  return <section className="admin-workspace">
    <PanelTitle kicker="OPERATIONS / AT A GLANCE" title="TODAY'S FIELD." description="Live counts are calculated from the connected competition records."/>
    <div className="admin-metric-grid">
      <Metric icon={Users} label="REGISTERED PLAYERS" value={totals.players} detail={`${totals.activePlayers} active · ${totals.suspendedPlayers} suspended`}/>
      <Metric icon={Gamepad2} label="PUBLISHED CHALLENGES" value={totals.liveChallenges} detail={`${data.games.filter(game => game.status === "draft").length} drafts ready`}/>
      <Metric icon={ClipboardList} label="NEEDS REVIEW" value={totals.pending} detail="Submitted or under review" alert={totals.pending > 0}/>
      <Metric icon={Trophy} label="VERIFIED POINTS" value={totals.points} detail={`${data.scores.filter(score => score.verified_at).length} score records`}/>
    </div>
    <div className="admin-overview-grid">
      <section className="admin-work-card"><div className="admin-card-heading"><div><span className="section-kicker">INCOMING</span><h2>SUBMISSION QUEUE</h2></div><button className="admin-inline-link" onClick={() => onNavigate("submissions")}>OPEN QUEUE <ArrowRight size={14}/></button></div>
        {loading ? <AdminTableSkeleton/> : data.submissions.filter(item => ["submitted", "under_review"].includes(item.status)).slice(0, 5).length === 0 ? <EmptyMessage title="QUEUE CLEAR" text="New submissions will appear here for review."/> : <div className="admin-queue">{data.submissions.filter(item => ["submitted", "under_review"].includes(item.status)).slice(0, 5).map(item => <div key={item.id}><div><strong>@{playerById.get(item.player_id)?.username || "Unknown player"}</strong><span>{gameById.get(item.game_id)?.title || "Challenge"}</span></div><StatusBadge status={item.status}/></div>)}</div>}
      </section>
      <section className="admin-work-card admin-quick-actions"><div className="section-kicker">QUICK ACCESS</div><h2>KEEP THE<br/><em>SEASON MOVING.</em></h2><button onClick={() => onNavigate("challenges")}><Gamepad2 size={17}/> Manage challenges <ArrowRight size={14}/></button><button onClick={() => onNavigate("players")}><Users size={17}/> Manage players <ArrowRight size={14}/></button><button onClick={() => onNavigate("announcements")}><Bell size={17}/> Publish an update <ArrowRight size={14}/></button></section>
    </div>
    <section className="admin-work-card admin-recent-activity"><div className="admin-card-heading"><div><span className="section-kicker">MOST RECENT</span><h2>SCORE CHANGES</h2></div><button className="admin-inline-link" onClick={() => onNavigate("scores")}>VIEW AUDIT <ArrowRight size={14}/></button></div>
      {loading ? <AdminTableSkeleton/> : data.audit.length === 0 ? <EmptyMessage title="NO SCORE CHANGES YET" text="Verified score changes will be recorded here with their reason and timestamp."/> : <div className="admin-activity-list">{data.audit.slice(0, 5).map(log => <ActivityRow key={log.id} item={log} playerById={playerById} gameById={gameById}/>)}</div>}
    </section>
  </section>;
}

function PlayersPanel({ data, loading, busy, onInvitePlayer, onAddPlayer, onUpdatePlayer, onStatus, onResetPassword }) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [editing, setEditing] = useState(null);
  const [editError, setEditError] = useState("");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteError, setInviteError] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [addError, setAddError] = useState("");
  const players = data.players.filter(item => item.role === "player");
  const filtered = players.filter(item => {
    const match = `${item.player_id} ${item.full_name} ${item.username}`.toLowerCase().includes(search.toLowerCase());
    return match && (filter === "all" || item.status === filter);
  });
  async function submitEdit(event) {
    event.preventDefault(); setEditError("");
    try {
      const form = new FormData(event.currentTarget);
      await onUpdatePlayer(editing.id, { full_name: form.get("full_name"), username: form.get("username") });
      setEditing(null);
    } catch (error) { setEditError(errorMessage(error)); }
  }
  async function submitInvite(event) {
    event.preventDefault(); setInviteError("");
    const form = new FormData(event.currentTarget);
    try {
      await onInvitePlayer({ full_name: form.get("full_name"), username: form.get("username"), email: form.get("email") });
      setInviteOpen(false);
    } catch (error) { setInviteError(errorMessage(error)); }
  }
  async function submitAdd(event) {
    event.preventDefault(); setAddError("");
    const form = new FormData(event.currentTarget);
    try {
      await onAddPlayer({ full_name: form.get("full_name"), username: form.get("username"), password: form.get("password") });
      setAddOpen(false);
    } catch (error) { setAddError(errorMessage(error)); }
  }
  return <section className="admin-workspace">
    <PanelTitle kicker="ROSTER / ACCOUNT CONTROL" title="THE PLAYERS." description="Invite participants securely, manage account access and recover logins." action={<div className="admin-console-actions"><button className="button button-ghost" type="button" onClick={() => { setAddError(""); setAddOpen(true); }}>ADD PLAYER <ArrowRight size={14}/></button><button className="button button-red" type="button" onClick={() => { setInviteError(""); setInviteOpen(true); }}>INVITE PLAYER <ArrowRight size={14}/></button></div>}/>
    <div className="admin-panel-toolbar"><label className="admin-search"><Search size={15}/><input value={search} onChange={event => setSearch(event.target.value)} placeholder="Find a player or Player ID" aria-label="Search players"/></label><select value={filter} onChange={event => setFilter(event.target.value)} aria-label="Filter player status"><option value="all">All statuses</option><option value="active">Active</option><option value="pending">Pending</option><option value="suspended">Suspended</option></select><span className="admin-result-count">{filtered.length} / {players.length} PLAYERS</span></div>
    {addOpen && <section className="admin-work-card admin-editor"><div className="admin-card-heading"><div><span className="section-kicker">DIRECT ACCOUNT PROVISIONING</span><h2>ADD A PLAYER.</h2></div><button className="link-btn" type="button" onClick={() => setAddOpen(false)}>CLOSE</button></div><p className="admin-invite-help">Create an active account now. Share the password with the player securely.</p>{addError && <div className="alert error" role="alert">{addError}</div>}<form className="admin-invite-form" onSubmit={submitAdd}><label>FULL NAME<input name="full_name" required maxLength="60" autoComplete="name"/></label><label>USERNAME<input name="username" required minLength="2" maxLength="30" pattern="[A-Za-z0-9_.?¿]+" autoComplete="username"/></label><label>PASSWORD<input name="password" type="password" required maxLength="1024" autoComplete="new-password"/></label><div className="admin-form-actions"><button className="button button-ghost" type="button" onClick={() => setAddOpen(false)}>CANCEL</button><button className="button button-red" disabled={busy}>{busy ? "ADDING PLAYER..." : "ADD PLAYER"}</button></div></form></section>}
    {inviteOpen && <section className="admin-work-card admin-editor"><div className="admin-card-heading"><div><span className="section-kicker">SECURE ACCOUNT PROVISIONING</span><h2>INVITE A PLAYER.</h2></div><button className="link-btn" type="button" onClick={() => setInviteOpen(false)}>CLOSE</button></div><p className="admin-invite-help">A permanent Player ID is generated by the database. Supabase emails a secure link so the player can set their password. New accounts start pending until you activate them.</p>{inviteError && <div className="alert error" role="alert">{inviteError}</div>}<form className="admin-invite-form" onSubmit={submitInvite}><label>FULL NAME<input name="full_name" required maxLength="60" autoComplete="name"/></label><label>USERNAME<input name="username" required minLength="2" maxLength="30" pattern="[A-Za-z0-9_.?¿]+" autoComplete="username"/></label><label>EMAIL ADDRESS<input name="email" type="email" required maxLength="254" autoComplete="email"/></label><div className="admin-form-actions"><button className="button button-ghost" type="button" onClick={() => setInviteOpen(false)}>CANCEL</button><button className="button button-red" disabled={busy}>{busy ? "SENDING INVITE..." : "SEND SECURE INVITE"}</button></div></form></section>}
    {editing && <div className="admin-modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setEditing(null); }}><section className="admin-modal" role="dialog" aria-modal="true" aria-labelledby="edit-player-title"><button className="admin-modal-close" type="button" onClick={() => setEditing(null)} aria-label="Close"><X size={18}/></button><div className="section-kicker">PLAYER PROFILE / {editing.player_id}</div><h2 id="edit-player-title">EDIT PLAYER.</h2><p>Player ID and role stay permanent. Name and username changes are validated by the server.</p>{editError && <div className="alert error" role="alert">{editError}</div>}<form className="admin-form" onSubmit={submitEdit}><label>FULL NAME<input name="full_name" required maxLength="60" defaultValue={editing.full_name || editing.display_name}/></label><label>USERNAME<input name="username" required minLength="2" maxLength="30" pattern="[A-Za-z0-9_.?¿]+" defaultValue={editing.username}/></label><div className="admin-form-actions"><button type="button" className="button button-ghost" onClick={() => setEditing(null)}>CANCEL</button><button className="button button-red" disabled={busy}>SAVE PLAYER</button></div></form></section></div>}
    <div className="admin-work-card admin-table-card"><div className="admin-card-heading"><div><span className="section-kicker">ACCOUNT DIRECTORY</span><h2>REGISTERED PLAYERS <small>{players.length}</small></h2></div><span className="admin-fixed-roster"><Shield size={13}/> 24 PLAYER CAP</span></div>
      {loading ? <AdminTableSkeleton/> : <div className="table-wrap"><table className="admin-table admin-console-table"><thead><tr><th>SEAT</th><th>PLAYER ID</th><th>PLAYER</th><th>STATUS</th><th>SECURITY</th><th>ACTIONS</th></tr></thead><tbody>{filtered.map(player => <tr key={player.id}><td>{rosterFor(player)?.number ?? "—"}</td><td className="admin-mono">{player.player_id || "—"}</td><td><strong>@{player.username}</strong><small>{player.full_name || player.display_name}</small></td><td><StatusBadge status={player.status}/></td><td>{player.must_change_password ? <span className="admin-needs-password">PASSWORD RESET REQUIRED</span> : <span className="admin-muted-cell">SECURE</span>}</td><td><div className="admin-row-actions"><button className="link-btn" type="button" disabled={busy} onClick={() => { setEditError(""); setEditing(player); }}>EDIT</button>{player.status === "active" ? <button className="link-btn danger" type="button" disabled={busy} onClick={() => onStatus(player, "suspended")}>SUSPEND</button> : <button className="link-btn" type="button" disabled={busy} onClick={() => onStatus(player, "active")}>ACTIVATE</button>}<button className="link-btn" type="button" disabled={busy} onClick={() => onResetPassword(player)}>RESET PASSWORD</button></div></td></tr>)}{filtered.length === 0 && <tr><td colSpan="6"><EmptyMessage title="NO MATCHES" text="Adjust the search or status filter."/></td></tr>}</tbody></table></div>}
    </div>
  </section>;
}

function ChallengesPanel({ data, loading, busy, onSaveChallenge }) {
  const [form, setForm] = useState(EMPTY_CHALLENGE);
  const [showForm, setShowForm] = useState(false);
  const [formError, setFormError] = useState("");
  function edit(game) {
    setForm({ ...game, day_number: String(game.day_number), max_points: String(game.max_points), opens_at: toDateInput(game.opens_at), closes_at: toDateInput(game.closes_at) });
    setFormError(""); setShowForm(true);
  }
  async function submit(event) {
    event.preventDefault(); setFormError("");
    if (form.opens_at && form.closes_at && new Date(form.closes_at) <= new Date(form.opens_at)) { setFormError("The deadline must be after the opening time."); return; }
    try {
      await onSaveChallenge(form);
      setForm(EMPTY_CHALLENGE); setShowForm(false);
    } catch (error) { setFormError(errorMessage(error)); }
  }
  return <section className="admin-workspace">
    <PanelTitle kicker="SCHEDULE / GAME ARENAS" title="CHALLENGES." description="Create and schedule competition entries. Publish only when the challenge is ready for players." action={<button className="button button-red" type="button" onClick={() => { setForm(EMPTY_CHALLENGE); setFormError(""); setShowForm(true); }}>NEW CHALLENGE <ArrowRight size={14}/></button>}/>
    {showForm && <section className="admin-work-card admin-editor"><div className="admin-card-heading"><div><span className="section-kicker">CHALLENGE SETUP</span><h2>{form.id ? "EDIT CHALLENGE" : "CREATE CHALLENGE"}</h2></div><button className="link-btn" type="button" onClick={() => setShowForm(false)}>CLOSE</button></div>{formError && <div className="alert error" role="alert">{formError}</div>}<form className="admin-challenge-form" onSubmit={submit}><label>CHALLENGE TITLE<input required maxLength="100" value={form.title} onChange={event => setForm({ ...form, title: event.target.value })}/></label><label>GAME CATEGORY<input required maxLength="40" value={form.category} onChange={event => setForm({ ...form, category: event.target.value })}/></label><label>SEASON DAY<select value={form.day_number} onChange={event => setForm({ ...form, day_number: event.target.value })}>{Array.from({ length: 7 }, (_, index) => <option key={index + 1} value={index + 1}>Day {index + 1}</option>)}</select></label><label>MAXIMUM POINTS<input required type="number" min="1" max="100" value={form.max_points} onChange={event => setForm({ ...form, max_points: event.target.value })}/></label><label>OPENS AT<input type="datetime-local" value={form.opens_at} onChange={event => setForm({ ...form, opens_at: event.target.value })}/></label><label>SUBMISSION DEADLINE<input type="datetime-local" value={form.closes_at} onChange={event => setForm({ ...form, closes_at: event.target.value })}/></label><label className="admin-challenge-description">DESCRIPTION<textarea rows="3" maxLength="2000" value={form.description || ""} onChange={event => setForm({ ...form, description: event.target.value })}/></label><label>STATUS<select value={form.status} onChange={event => setForm({ ...form, status: event.target.value })}><option value="draft">Draft</option><option value="published">Published</option><option value="closed">Closed</option></select></label><div className="admin-form-actions"><button type="button" className="button button-ghost" onClick={() => setShowForm(false)}>CANCEL</button><button className="button button-red" disabled={busy}>{busy ? "SAVING..." : form.id ? "SAVE CHANGES" : "CREATE CHALLENGE"}</button></div></form></section>}
    {loading ? <AdminTableSkeleton/> : data.games.length === 0 ? <EmptyMessage title="NO CHALLENGES YET" text="Create the first challenge for Season 01."/> : <div className="admin-challenge-cards">{data.games.map(game => <article className="admin-work-card admin-challenge-card" key={game.id}><div className="admin-challenge-card-top"><span className="section-kicker">DAY {String(game.day_number).padStart(2, "0")} / {game.category}</span><StatusBadge status={game.status}/></div><div><h2>{game.title}</h2><p>{game.description || "No instructions have been added yet."}</p></div><div className="admin-challenge-meta"><span><b>{game.max_points}</b> MAX POINTS</span><span>OPENS {formatDate(game.opens_at)}</span><span>DEADLINE {formatDate(game.closes_at)}</span></div><button className="link-btn" type="button" disabled={busy} onClick={() => edit(game)}>EDIT CHALLENGE</button></article>)}</div>}
  </section>;
}

function DrawPromptsPanel({ busy }) {
  const [rows,setRows]=useState([]);const [monitor,setMonitor]=useState({players:[],assignments:[],audit:[]});const [settings,setSettings]=useState({drawing_seconds:{easy:180,medium:240,hard:300},guess_seconds:90,drawing_open:true,guessing_open:true});const [loading,setLoading]=useState(true);const [error,setError]=useState("");const [notice,setNotice]=useState("");const [editing,setEditing]=useState(null);const [selected,setSelected]=useState(null);const [extension,setExtension]=useState({player:"",stage:"drawing",difficulty:"easy",seconds:"300",reason:""});const [override,setOverride]=useState({player:"",delta:"",reason:""});
  async function refresh(){setLoading(true);const [promptRes,monitorRes]=await Promise.all([supabase.from("draw_prompts").select("id,difficulty,prompt,hint,active").order("difficulty").order("prompt"),supabase.rpc("game03_admin_monitor")]);if(promptRes.error)setError(promptRes.error.message);else setRows(promptRes.data||[]);if(monitorRes.error)setError(monitorRes.error.message);else{const m=monitorRes.data||{};setMonitor(m);if(m.settings)setSettings({drawing_seconds:m.settings.drawing_seconds||{easy:180,medium:240,hard:300},guess_seconds:m.settings.guess_seconds||90,drawing_open:m.settings.drawing_open,guessing_open:m.settings.guessing_open,drawing_start_deadline:m.settings.drawing_start_deadline,guessing_start_deadline:m.settings.guessing_start_deadline})}setLoading(false)}
  useEffect(()=>{void refresh()},[]);
  async function save(e){e.preventDefault();setError("");setNotice("");const f=new FormData(e.currentTarget);const payload={difficulty:f.get("difficulty"),prompt:String(f.get("prompt")).trim(),hint:String(f.get("hint")).trim(),active:f.get("active")==="on"};const result=editing?.id?await supabase.from("draw_prompts").update(payload).eq("id",editing.id):await supabase.from("draw_prompts").insert(payload);if(result.error){setError(result.error.message);return}setNotice("Prompt saved.");setEditing(null);await refresh()}
  async function toggle(row){const {error:err}=await supabase.from("draw_prompts").update({active:!row.active}).eq("id",row.id);if(err)setError(err.message);else await refresh()}
  async function remove(row){if(!window.confirm(`Delete prompt “${row.prompt}”?`))return;const {error:err}=await supabase.from("draw_prompts").delete().eq("id",row.id);if(err)setError(err.message);else await refresh()}
  async function saveSettings(e){e.preventDefault();setError("");const args={p_easy_seconds:Number(settings.drawing_seconds.easy),p_medium_seconds:Number(settings.drawing_seconds.medium),p_hard_seconds:Number(settings.drawing_seconds.hard),p_guess_seconds:Number(settings.guess_seconds),p_drawing_open:settings.drawing_open,p_guessing_open:settings.guessing_open,p_drawing_start_deadline:settings.drawing_start_deadline||null,p_guessing_start_deadline:settings.guessing_start_deadline||null};const {error:err}=await supabase.rpc("game03_admin_set_settings",args);if(err)setError(err.message);else{setNotice("Game 03 settings saved.");await refresh()}}
  async function submitExtension(e){e.preventDefault();setError("");const {error:err}=await supabase.rpc("game03_admin_extend",{p_player:extension.player,p_difficulty:extension.stage==="drawing"?extension.difficulty:null,p_stage:extension.stage,p_seconds:Number(extension.seconds),p_reason:extension.reason});if(err)setError(err.message);else{setNotice("Deadline extension recorded.");await refresh()}}
  async function submitOverride(e){e.preventDefault();setError("");const {error:err}=await supabase.rpc("game03_admin_override_raw",{p_player:override.player,p_raw_delta:Number(override.delta),p_reason:override.reason});if(err)setError(err.message);else{setNotice("Raw score adjustment recorded in the audit log.");setOverride({player:"",delta:"",reason:""});await refresh()}}
  async function finalize(){if(!window.confirm("Finalize closed Game 03? Unfinished incoming guesses will count as misses and final leaderboard scores will be written."))return;setError("");try{const {data,error:err}=await supabase.rpc("game03_finalize");if(err)throw err;setNotice(`Finalized. ${data?.da_vinci_awards||0} Da Vinci award(s) recorded.`);await refresh()}catch(err){setError(err.message||"Could not finalize Game 03.")}}
  const players=monitor.players||[];
  return <section className="admin-workspace"><PanelTitle kicker="GAME 03 / OPERATIONS" title="DRAW & GUESS." description="Manage prompts, stage access and timers. Review saved drawings and guesses, extend individual timers, and audit raw score adjustments." action={<div className="admin-console-actions"><button type="button" className="button button-ghost" onClick={finalize} disabled={busy}>FINALIZE CLOSED GAME</button><button type="button" className="button button-ghost" onClick={()=>refresh()} disabled={loading}>REFRESH GAME DATA</button></div>}/>{notice&&<div className="alert success" role="status">{notice}</div>}{error&&<div className="alert error" role="alert">{error}</div>}
    <section className="admin-work-card"><div className="admin-card-heading"><div><span className="section-kicker">LIVE OPERATIONS</span><h2>STAGES &amp; TIMERS</h2></div></div><form className="admin-challenge-form" onSubmit={saveSettings}>{[["easy","EASY DRAW SECONDS",30,600],["medium","MEDIUM DRAW SECONDS",30,600],["hard","HARD DRAW SECONDS",30,900]].map(([key,label,min,max])=><label key={key}>{label}<input type="number" min={min} max={max} required value={settings.drawing_seconds?.[key]??min} onChange={e=>setSettings({...settings,drawing_seconds:{...settings.drawing_seconds,[key]:e.target.value}})}/></label>)}<label>GUESS SECONDS<input type="number" min="15" max="600" required value={settings.guess_seconds} onChange={e=>setSettings({...settings,guess_seconds:e.target.value})}/></label><label>DRAW START DEADLINE<input type="datetime-local" value={toDateInput(settings.drawing_start_deadline)} onChange={e=>setSettings({...settings,drawing_start_deadline:e.target.value?new Date(e.target.value).toISOString():null})}/></label><label>GUESS START DEADLINE<input type="datetime-local" value={toDateInput(settings.guessing_start_deadline)} onChange={e=>setSettings({...settings,guessing_start_deadline:e.target.value?new Date(e.target.value).toISOString():null})}/></label><label className="admin-checkbox"><input type="checkbox" checked={settings.drawing_open} onChange={e=>setSettings({...settings,drawing_open:e.target.checked})}/> Drawing stage open</label><label className="admin-checkbox"><input type="checkbox" checked={settings.guessing_open} onChange={e=>setSettings({...settings,guessing_open:e.target.checked})}/> Guessing stage open</label><div className="admin-form-actions"><button type="submit" className="button button-red">SAVE GAME SETTINGS</button></div></form></section>
    <section className="admin-work-card admin-table-card"><div className="admin-card-heading"><div><span className="section-kicker">PLAYER PROGRESS</span><h2>COMPLETED POOL &amp; ASSIGNMENTS <small>{players.length}</small></h2></div></div>{loading?<AdminTableSkeleton/>:<div className="table-wrap"><table className="admin-table admin-console-table"><thead><tr><th>PLAYER</th><th>DRAWINGS</th><th>GUESSES</th><th>RAW SCORE</th><th>REVIEW</th></tr></thead><tbody>{players.map(p=><tr key={p.player_id}><td><strong>@{p.username}</strong><small>{p.player_code}</small></td><td>{p.drawings_submitted}/3</td><td>{p.guesses_done}/{p.assignments||0}</td><td>{p.raw_score}</td><td><button className="link-btn" type="button" onClick={()=>setSelected(p.player_id)}>REVIEW RECORDS</button></td></tr>)}</tbody></table></div>}</section>
    <section className="admin-work-card"><div className="admin-card-heading"><div><span className="section-kicker">ADMIN ACTIONS / AUDITED</span><h2>EXTEND OR ADJUST.</h2></div></div><div className="admin-score-editor"><form className="admin-score-form" onSubmit={submitExtension}><label>PLAYER<select required value={extension.player} onChange={e=>setExtension({...extension,player:e.target.value})}><option value="">Choose player</option>{players.map(p=><option key={p.player_id} value={p.player_id}>{p.player_code} · @{p.username}</option>)}</select></label><label>STAGE<select value={extension.stage} onChange={e=>setExtension({...extension,stage:e.target.value})}><option value="drawing">Drawing</option><option value="guessing">Guessing (all open assignments)</option></select></label>{extension.stage==="drawing"&&<label>DIFFICULTY<select value={extension.difficulty} onChange={e=>setExtension({...extension,difficulty:e.target.value})}><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select></label>}<label>ADD SECONDS<input type="number" min="1" max="3600" value={extension.seconds} onChange={e=>setExtension({...extension,seconds:e.target.value})}/></label><label className="admin-score-reason">REASON<input required minLength="3" maxLength="500" value={extension.reason} onChange={e=>setExtension({...extension,reason:e.target.value})}/></label><button className="button button-ghost">EXTEND DEADLINE</button></form><form className="admin-score-form" onSubmit={submitOverride}><label>PLAYER<select required value={override.player} onChange={e=>setOverride({...override,player:e.target.value})}><option value="">Choose player</option>{players.map(p=><option key={p.player_id} value={p.player_id}>{p.player_code} · @{p.username}</option>)}</select></label><label>RAW POINT ADJUSTMENT<input type="number" min="-10000" max="10000" required value={override.delta} onChange={e=>setOverride({...override,delta:e.target.value})}/></label><label className="admin-score-reason">REASON<input required minLength="3" maxLength="500" value={override.reason} onChange={e=>setOverride({...override,reason:e.target.value})}/></label><button className="button button-red">SAVE SCORE OVERRIDE</button></form></div></section>
    <section className="admin-work-card admin-table-card"><div className="admin-card-heading"><div><span className="section-kicker">PROMPT BANK</span><h2>DRAW PROMPTS <small>{rows.length}</small></h2></div><button type="button" className="button button-red" onClick={()=>setEditing({difficulty:"easy",active:true})}>ADD PROMPT</button></div>{editing&&<form className="admin-form" onSubmit={save}><label>DIFFICULTY<select name="difficulty" defaultValue={editing.difficulty}><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard</option></select></label><label>ANSWER PROMPT<input name="prompt" maxLength="120" required defaultValue={editing.prompt||""}/></label><label>OPTIONAL HINT<input name="hint" maxLength="120" defaultValue={editing.hint||""}/></label><label className="admin-checkbox"><input type="checkbox" name="active" defaultChecked={editing.active}/> Active for new players</label><div className="admin-form-actions"><button type="button" className="button button-ghost" onClick={()=>setEditing(null)}>CANCEL</button><button className="button button-red" disabled={busy}>SAVE PROMPT</button></div></form>}{loading?<AdminTableSkeleton/>:<div className="table-wrap"><table className="admin-table admin-console-table"><thead><tr><th>LEVEL</th><th>ANSWER</th><th>HINT</th><th>STATUS</th><th>ACTIONS</th></tr></thead><tbody>{rows.map(row=><tr key={row.id}><td>{row.difficulty.toUpperCase()}</td><td>{row.prompt}</td><td>{row.hint||"—"}</td><td><StatusBadge status={row.active?"active":"inactive"}/></td><td><div className="admin-row-actions"><button className="link-btn" disabled={busy} onClick={()=>setEditing(row)} type="button">EDIT</button><button className="link-btn" disabled={busy} onClick={()=>toggle(row)} type="button">{row.active?"DISABLE":"ENABLE"}</button><button className="link-btn danger" disabled={busy} onClick={()=>remove(row)} type="button">DELETE</button></div></td></tr>)}</tbody></table></div>}</section>
    <section className="admin-work-card admin-table-card"><div className="admin-card-heading"><div><span className="section-kicker">AUDIT</span><h2>GAME 03 ADMIN ACTIONS</h2></div></div><div className="table-wrap"><table className="admin-table admin-console-table"><thead><tr><th>TIME</th><th>ACTION</th><th>PLAYER</th><th>DETAILS</th><th>REASON</th></tr></thead><tbody>{(monitor.audit||[]).map(a=><tr key={a.id}><td>{formatDate(a.created_at)}</td><td>{a.action}</td><td>{players.find(p=>p.player_id===a.player_id)?.username||"—"}</td><td>{JSON.stringify(a.details)}</td><td>{a.reason}</td></tr>)}</tbody></table></div></section>
    {selected&&<div className="admin-modal-backdrop" role="presentation" onMouseDown={e=>e.target===e.currentTarget&&setSelected(null)}><section className="admin-modal" role="dialog" aria-modal="true"><button className="admin-modal-close" onClick={()=>setSelected(null)} type="button">CLOSE</button><div className="section-kicker">GAME 03 / REVIEW</div><h2>PLAYER RECORDS.</h2><h3>DRAWINGS</h3>{(monitor.drawings||[]).filter(d=>d.player_id===selected).map((d,i)=><article className="admin-work-card" key={`${d.player_id}-${d.difficulty}-${i}`}><strong>{d.difficulty?.toUpperCase()} · {d.answer} · {d.status}</strong><pre>{JSON.stringify(d.strokes||[],null,2)}</pre></article>)}<h3>GUESSES</h3>{(monitor.assignments||[]).filter(a=>a.guesser_id===selected||a.artist_id===selected).map(a=><article className="admin-work-card" key={a.id}><strong>{a.difficulty?.toUpperCase()} · @{players.find(p=>p.player_id===a.guesser_id)?.username||"player"} guessed @{players.find(p=>p.player_id===a.artist_id)?.username||"artist"}</strong><p>Answer: {a.answer} · Guess: {a.guess_text||"(not submitted)"} · {a.correct?"CORRECT":"INCORRECT / OPEN"} · Hint: {a.hint_used?"used":"no"}</p><pre>{JSON.stringify(a.strokes||[],null,2)}</pre></article>)}</section></div>}
  </section>
}

function SubmissionsPanel({ data, loading, busy, playerById, gameById, onReview }) {
  const [filter, setFilter] = useState("pending");
  const [selected, setSelected] = useState(null);
  const submissions = data.submissions.filter(item => filter === "all" || (filter === "pending" ? ["submitted", "under_review"].includes(item.status) : item.status === filter));
  const selectedItem = submissions.find(item => item.id === selected);
  return <section className="admin-workspace">
    <PanelTitle kicker="PLAYER WORK / VERIFICATION" title="SUBMISSIONS." description="Review submitted work, give feedback and record verified points."/>
    <div className="admin-panel-toolbar"><label className="admin-toolbar-select">SHOW<select value={filter} onChange={event => setFilter(event.target.value)}><option value="pending">Needs review</option><option value="verified">Verified</option><option value="rejected">Rejected</option><option value="all">All submissions</option></select></label><span className="admin-result-count">{submissions.length} RECORDS · LAST 200</span></div>
    {selectedItem && <ReviewEditor key={selectedItem.id} submission={selectedItem} player={playerById.get(selectedItem.player_id)} game={gameById.get(selectedItem.game_id)} score={data.scores.find(item => item.player_id === selectedItem.player_id && item.game_id === selectedItem.game_id)} busy={busy} onClose={() => setSelected(null)} onSave={values => onReview(selectedItem, values)}/>}
    {loading ? <AdminTableSkeleton/> : <div className="admin-work-card admin-table-card"><div className="table-wrap"><table className="admin-table admin-console-table"><thead><tr><th>SUBMITTED</th><th>PLAYER</th><th>CHALLENGE</th><th>STATUS</th><th>RESPONSE</th><th>ACTION</th></tr></thead><tbody>{submissions.map(item => { const response = item.payload?.response ?? item.payload?.text ?? item.payload?.score; return <tr key={item.id}><td>{formatDate(item.submitted_at)}</td><td><strong>@{playerById.get(item.player_id)?.username || "Unknown"}</strong><small>{playerById.get(item.player_id)?.player_id || ""}</small></td><td>{gameById.get(item.game_id)?.title || "Challenge"}</td><td><StatusBadge status={item.status}/></td><td className="admin-response-cell">{response !== undefined ? String(response).slice(0, 100) : item.evidence_path ? "Evidence attached" : "Response submitted"}</td><td><button className="link-btn" type="button" onClick={() => setSelected(item.id)}>REVIEW <ArrowRight size={12}/></button></td></tr>; })}{submissions.length === 0 && <tr><td colSpan="6"><EmptyMessage title="NO SUBMISSIONS HERE" text="There are no records for this filter yet."/></td></tr>}</tbody></table></div></div>}
  </section>;
}

function ReviewEditor({ submission, player, game, score, busy, onClose, onSave }) {
  const [status, setStatus] = useState("verified");
  const [points, setPoints] = useState(String(score?.points ?? 0));
  const [feedback, setFeedback] = useState(submission.feedback || "");
  const [reason, setReason] = useState("");
  const [localError, setLocalError] = useState("");
  async function submit(event) {
    event.preventDefault(); setLocalError("");
    if (status === "verified" && (Number(points) < 0 || Number(points) > Number(game?.max_points || 100))) { setLocalError(`Points must be between 0 and ${game?.max_points || 100}.`); return; }
    try { await onSave({ status, points, feedback, reason }); onClose(); }
    catch (error) { setLocalError(errorMessage(error)); }
  }
  return <section className="admin-work-card admin-review-editor"><div className="admin-card-heading"><div><span className="section-kicker">REVIEW / {player?.player_id || "PLAYER"}</span><h2>@{player?.username || "UNKNOWN"} · {game?.title || "CHALLENGE"}</h2></div><button className="link-btn" type="button" onClick={onClose}>CLOSE</button></div><div className="admin-submission-response"><span className="section-kicker">SUBMITTED RESPONSE</span><pre>{JSON.stringify(submission.payload, null, 2)}</pre>{submission.evidence_path && <p>Evidence file: {submission.evidence_path}</p>}</div>{localError && <div className="alert error" role="alert">{localError}</div>}<form className="admin-review-form" onSubmit={submit}><label>DECISION<select value={status} onChange={event => setStatus(event.target.value)}><option value="verified">Verify and award score</option><option value="under_review">Keep under review</option><option value="rejected">Reject submission</option></select></label>{status === "verified" && <label>POINTS / {game?.max_points || 100}<input type="number" min="0" max={game?.max_points || 100} required value={points} onChange={event => setPoints(event.target.value)}/></label>}<label className="admin-review-wide">FEEDBACK FOR PLAYER<textarea rows="3" maxLength="2000" value={feedback} onChange={event => setFeedback(event.target.value)}/></label>{status === "verified" && <label className="admin-review-wide">SCORING REASON<input required minLength="3" maxLength="500" value={reason} onChange={event => setReason(event.target.value)} placeholder="Why these points were awarded or changed"/></label>}<div className="admin-form-actions"><button type="button" className="button button-ghost" onClick={onClose}>CANCEL</button><button className="button button-red" disabled={busy}>{busy ? "SAVING..." : "SAVE REVIEW"}</button></div></form></section>;
}

function ScoresPanel({ data, loading, busy, playerById, gameById, onAdjustScore }) {
  return <section className="admin-workspace">
    <PanelTitle kicker="OFFICIAL RESULTS / AUDIT TRAIL" title="SCORE CONTROL." description="Manual adjustments are validated against each challenge maximum and written to the audit log."/>
    <ScoreEditor players={data.players.filter(item => item.role === "player")} games={data.games} busy={busy} onSave={onAdjustScore}/>
    <section className="admin-work-card"><div className="admin-card-heading"><div><span className="section-kicker">IMMUTABLE HISTORY</span><h2>SCORE CHANGES <small>{data.audit.length}</small></h2></div></div>{loading ? <AdminTableSkeleton/> : data.audit.length === 0 ? <EmptyMessage title="NO ADJUSTMENTS RECORDED" text="The system records each manual score creation, change and removal here."/> : <div className="table-wrap"><table className="admin-table admin-console-table"><thead><tr><th>TIME</th><th>PLAYER</th><th>CHALLENGE</th><th>CHANGE</th><th>REASON</th></tr></thead><tbody>{data.audit.map(item => <tr key={item.id}><td>{formatDate(item.created_at)}</td><td>@{playerById.get(item.player_id)?.username || "Player removed"}</td><td>{gameById.get(item.game_id)?.title || "Challenge removed"}</td><td className="admin-score-change">{item.previous_points === null ? "NEW" : item.previous_points} <ArrowRight size={12}/> {item.new_points === null ? "REMOVED" : item.new_points}</td><td className="admin-reason-cell">{item.reason}</td></tr>)}</tbody></table></div>}</section>
  </section>;
}

function ScoreEditor({ players, games, busy, onSave }) {
  const [playerId, setPlayerId] = useState("");
  const [gameId, setGameId] = useState("");
  const [points, setPoints] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const game = games.find(item => item.id === gameId);
  async function submit(event) {
    event.preventDefault(); setError("");
    try {
      await onSave({ player_id: playerId, game_id: gameId, points, reason });
      setPoints(""); setReason("");
    } catch (err) { setError(errorMessage(err)); }
  }
  return <section className="admin-work-card admin-score-editor"><div><span className="section-kicker">MANUAL CORRECTION</span><h2>AWARD OR ADJUST SCORE.</h2><p>Use this for verified results that need an organiser correction. The audit log keeps the before and after values.</p></div><form className="admin-score-form" onSubmit={submit}>{error && <div className="alert error admin-score-error" role="alert">{error}</div>}<label>PLAYER<select required value={playerId} onChange={event => setPlayerId(event.target.value)}><option value="">Choose player</option>{players.map(player => <option key={player.id} value={player.id}>{player.player_id} · @{player.username}</option>)}</select></label><label>CHALLENGE<select required value={gameId} onChange={event => setGameId(event.target.value)}><option value="">Choose challenge</option>{games.map(item => <option key={item.id} value={item.id}>{item.title} · max {item.max_points}</option>)}</select></label><label>POINTS{game && <small>0–{game.max_points}</small>}<input required type="number" min="0" max={game?.max_points || 100} value={points} onChange={event => setPoints(event.target.value)}/></label><label className="admin-score-reason">REASON<input required minLength="3" maxLength="500" value={reason} onChange={event => setReason(event.target.value)} placeholder="Required for the audit trail"/></label><button className="button button-red" disabled={busy || !players.length || !games.length}>{busy ? "SAVING..." : "SAVE VERIFIED SCORE"}</button></form></section>;
}

function AnnouncementsPanel({ data, loading, busy, onSaveAnnouncement, onDeleteAnnouncement }) {
  const [editing, setEditing] = useState(null);
  const [error, setError] = useState("");
  async function submit(event) {
    event.preventDefault(); setError("");
    const form = new FormData(event.currentTarget);
    try {
      await onSaveAnnouncement({ id: editing?.id, title: form.get("title"), body: form.get("body"), published: form.get("published") === "on" });
      setEditing(null);
    } catch (err) { setError(errorMessage(err)); }
  }
  return <section className="admin-workspace">
    <PanelTitle kicker="PUBLIC INFORMATION / BROADCAST" title="ANNOUNCEMENTS." description="Draft and publish tournament updates. Only published notices are public." action={<button className="button button-red" type="button" onClick={() => { setError(""); setEditing({ title: "", body: "", published: true }); }}>NEW ANNOUNCEMENT <ArrowRight size={14}/></button>}/>
    {editing && <section className="admin-work-card admin-editor" key={editing.id || "new-announcement"}><div className="admin-card-heading"><div><span className="section-kicker">BROADCAST MESSAGE</span><h2>{editing.id ? "EDIT ANNOUNCEMENT" : "NEW ANNOUNCEMENT"}</h2></div><button className="link-btn" type="button" onClick={() => setEditing(null)}>CLOSE</button></div>{error && <div className="alert error" role="alert">{error}</div>}<form className="admin-form" onSubmit={submit}><label>TITLE<input required maxLength="120" name="title" defaultValue={editing.title}/></label><label>MESSAGE<textarea required rows="5" maxLength="5000" name="body" defaultValue={editing.body}/></label><label className="admin-checkbox"><input type="checkbox" name="published" defaultChecked={editing.published}/> Publish this announcement now</label><div className="admin-form-actions"><button className="button button-ghost" type="button" onClick={() => setEditing(null)}>CANCEL</button><button className="button button-red" disabled={busy}>{busy ? "SAVING..." : "SAVE ANNOUNCEMENT"}</button></div></form></section>}
    {loading ? <AdminTableSkeleton/> : data.announcements.length === 0 ? <EmptyMessage title="NO ANNOUNCEMENTS YET" text="Publish the first tournament update when you are ready."/> : <div className="admin-announcements">{data.announcements.map(item => <article className="admin-work-card admin-announcement-card" key={item.id}><div className="admin-announcement-top"><StatusBadge status={item.published ? "published" : "draft"}/><time>{formatDate(item.created_at)}</time></div><h2>{item.title}</h2><p>{item.body}</p><div className="admin-row-actions"><button className="link-btn" type="button" onClick={() => { setError(""); setEditing(item); }}>EDIT</button><button className="link-btn danger" type="button" disabled={busy} onClick={() => onDeleteAnnouncement(item)}>DELETE</button></div></article>)}</div>}
  </section>;
}

function PanelTitle({ kicker, title, description, action }) {
  return <div className="admin-panel-title"><div><span className="section-kicker">{kicker}</span><h2>{title}</h2><p>{description}</p></div>{action}</div>;
}

function Metric({ icon: Icon, label, value, detail, alert }) {
  return <article className={`admin-metric${alert ? " alert" : ""}`}><div className="admin-metric-icon"><Icon size={18}/></div><span>{label}</span><strong>{value}</strong><small>{detail}</small></article>;
}

function StatusBadge({ status }) { return <span className={`admin-status admin-status-${String(status || "unknown").replaceAll("_", "-")}`}>{statusLabel(status)}</span>; }

function EmptyMessage({ title, text }) { return <div className="admin-empty"><Activity size={18}/><strong>{title}</strong><span>{text}</span></div>; }

function ActivityRow({ item, playerById, gameById }) {
  return <div className="admin-activity-row"><span className="admin-activity-icon"><Check size={15}/></span><div><strong>@{playerById.get(item.player_id)?.username || "Player"}</strong><span>{gameById.get(item.game_id)?.title || "Challenge"} · {item.previous_points === null ? "new score" : `${item.previous_points} to ${item.new_points ?? "removed"}`}</span></div><time>{formatDate(item.created_at)}</time></div>;
}
