import { useEffect, useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, Eye, EyeOff, Globe2, LockKeyhole, ShieldCheck, Trophy } from "lucide-react";
import { useAuth } from "../contexts/AuthContext.jsx";
import { ROSTER } from "../roster.js";
import { AuthPageSkeleton } from "../components/common/LoadingSkeletons.jsx";

export default function Login() {
  const {
    loading,
    isAuthenticated,
    profile,
    mustChangePassword,
    signIn,
    changePassword,
    signOut
  } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = location.state?.from && location.state.from !== "/login" ? location.state.from : null;
  const destination = (role) => from || (role === "admin" ? "/admin/dashboard" : "/player/dashboard");

  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showNew, setShowNew] = useState(false);

  useEffect(() => {
    if (!loading && isAuthenticated && !mustChangePassword) {
      navigate(destination(profile?.role), { replace: true });
    }
  }, [loading, isAuthenticated, mustChangePassword, profile?.role, navigate, from]);

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setError("");
    setSuccess("");

    const cleanName = name.trim();
    const cleanUsername = username.trim();
    if (!cleanName) { setError("Please enter your name."); return; }
    if (!/^[A-Za-z0-9_.?¿]{2,30}$/.test(cleanUsername)) {
      setError("Username must match the Season 01 roster (2-30 letters, numbers, dots, underscores, ? or ¿).");
      return;
    }
    if (!password) { setError("Please enter your password."); return; }

    setBusy(true);
    try {
      const nextProfile = await signIn({ name: cleanName, username: cleanUsername, password });
      setSuccess("Access verified. Opening your arena...");
      setPassword("");
      if (nextProfile?.must_change_password) return;
      navigate(destination(nextProfile?.role), { replace: true });
    } catch (err) {
      setError(err.message || "We couldn't verify those details. Check your name, username and password, then try again.");
    } finally {
      setBusy(false);
    }
  }

  async function submitNewPassword(e) {
    e.preventDefault();
    if (busy) return;
    setError("");
    setSuccess("");
    if (newPassword.length < 8) { setError("New password must be at least 8 characters."); return; }
    if (newPassword !== confirmPassword) { setError("The two passwords do not match."); return; }
    setBusy(true);
    try {
      await changePassword(newPassword);
      setSuccess("Password updated. Opening your arena...");
      setNewPassword("");
      setConfirmPassword("");
      navigate(destination(profile?.role), { replace: true });
    } catch (err) {
      setError(err.message || "Could not update your password. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return <AuthPageSkeleton />;
  }

  if (isAuthenticated && mustChangePassword) {
    return <div className="auth-page">
      <section className="auth-showcase">
        <div className="auth-showcase-inner">
          <div className="section-kicker">JOHNAYO GAMES / SEASON 01</div>
          <h1>SECURE YOUR<br/><em>ARENA.</em></h1>
          <p className="auth-tagline">DIFFERENT LOCATIONS. DIFFERENT SCHEDULES. ONE LEADERBOARD.</p>
          <p className="auth-copy">Before your first session, set a personal password only you know.</p>
          <div className="auth-pillars">
            <div><ShieldCheck size={18}/><span>PRIVATE ACCOUNT</span></div>
            <div><Trophy size={18}/><span>VERIFIED STANDINGS</span></div>
            <div><Globe2 size={18}/><span>PLAY ANYWHERE</span></div>
          </div>
        </div>
      </section>
      <section className="auth-panel">
        <form className="auth-form" onSubmit={submitNewPassword}>
          <div className="form-title"><span>FIRST LOGIN / PASSWORD SETUP</span><span>SEASON 01</span></div>
          <h2 className="auth-form-heading">SET A NEW PASSWORD.</h2>
          <p className="auth-form-sub">Signed in as @{profile?.username}. Choose a password with at least 8 characters.</p>
          <label>NEW PASSWORD
            <span className="password-wrap">
              <input
                type={showNew ? "text" : "password"}
                autoComplete="new-password"
                required
                minLength="8"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 8 characters"
              />
              <button className="password-toggle" type="button" onClick={() => setShowNew(v => !v)}>{showNew ? "HIDE" : "SHOW"}</button>
            </span>
          </label>
          <label>CONFIRM PASSWORD
            <span className="password-wrap">
              <input
                type={showNew ? "text" : "password"}
                autoComplete="new-password"
                required
                minLength="8"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat your new password"
              />
              <button className="password-toggle" type="button" onClick={() => setShowNew(v => !v)}>{showNew ? "HIDE" : "SHOW"}</button>
            </span>
          </label>
          {error && <div className="alert error" role="alert">{error}</div>}
          {success && <div className="alert success" role="status">{success}</div>}
          <button className="button button-red" type="submit" disabled={busy}>{busy ? "UPDATING..." : "SAVE PASSWORD"} <ArrowRight size={17}/></button>
          <button type="button" className="link-btn auth-alt" onClick={signOut}>SIGN OUT</button>
        </form>
      </section>
    </div>;
  }

  if (isAuthenticated) {
    return <Navigate to={destination(profile?.role)} replace />;
  }

  return <div className="auth-page">
    <section className="auth-showcase">
      <div className="auth-showcase-inner">
        <div className="section-kicker">JOHNAYO GAMES / SEASON 01</div>
        <h1>YOUR GAME<br/><em>STARTS HERE.</em></h1>
        <p className="auth-tagline">DIFFERENT LOCATIONS. DIFFERENT SCHEDULES. ONE LEADERBOARD.</p>
        <p className="auth-copy">Seven days. Six game arenas. One ultimate champion. Sign in with the name, username and password registered for your seat in Season 01.</p>
        <div className="auth-pillars">
          <div><ShieldCheck size={18}/><span>PRIVATE ENTRY</span></div>
          <div><Trophy size={18}/><span>VERIFIED POINTS</span></div>
          <div><Globe2 size={18}/><span>ONLINE &amp; ASYNCHRONOUS</span></div>
        </div>
        <div className="auth-season-stamp"><span>SEASON</span><strong>01</strong><span>THE INAUGURAL ARENA</span></div>
        <div className="roster-panel">
          <div className="roster-panel-head"><span>SEASON 01 ROSTER</span><span>NO. / ID / NAME / USERNAME</span></div>
          <div className="roster-grid">
            {ROSTER.filter((entry) => entry.role !== "admin").map((entry) => (
              <button
                type="button"
                className="roster-row"
                key={entry.player_id}
                onClick={() => {
                  setName(entry.name);
                  setUsername(entry.username);
                  setError("");
                  document.getElementById("login-password")?.focus();
                }}
                title={`Select ${entry.name}'s name and username`}
              >
                <span className="roster-no">{entry.number}</span>
                <span className="roster-id">{entry.player_id}</span>
                <span className="roster-name">{entry.name}</span>
                <span className="roster-user">{entry.username}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
    <section className="auth-panel">
      <form className="auth-form" onSubmit={submit} noValidate>
        <div className="form-title"><span>PLAYER LOGIN / SEASON 01</span><span>SECURE ACCESS</span></div>
        <h2 className="auth-form-heading">WELCOME TO THE ARENA.</h2>
        <p className="auth-form-sub">Select your seat from the Season 01 roster, then enter your password.</p>
        <label>NAME
          <input type="text" autoComplete="name" required value={name} onChange={e => setName(e.target.value)} placeholder="Your registered name" />
        </label>
        <label>USERNAME
          <input type="text" autoComplete="username" required value={username} onChange={e => setUsername(e.target.value)} placeholder="Your username" />
        </label>
        <label>PASSWORD
          <span className="password-wrap">
            <input
              id="login-password"
              type={showPassword ? "text" : "password"}
              autoComplete="current-password"
              required
              value={password}
              onChange={e => setPassword(e.target.value)}
              placeholder="Your password"
            />
            <button className="password-toggle" type="button" onClick={() => setShowPassword(v => !v)}>{showPassword ? "HIDE" : "SHOW"}</button>
          </span>
        </label>
        {error && <div className="alert error" role="alert">{error}</div>}
        {success && <div className="alert success" role="status">{success}</div>}
        <button className="button button-red" type="submit" disabled={busy}>{busy ? "SIGNING IN..." : "SIGN IN"} <ArrowRight size={17}/></button>
        <div className="auth-form-foot"><LockKeyhole size={13}/><span>Protected by Supabase Auth. Account access is verified server-side.</span></div>
        <p className="login-hint"><Link to="/">Back to homepage</Link></p>
      </form>
    </section>
  </div>;
}
