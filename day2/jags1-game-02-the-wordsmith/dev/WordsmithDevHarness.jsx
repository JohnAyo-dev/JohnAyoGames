import { useEffect, useState } from "react";
import { Wordsmith } from "../src/index.js";

const PROFILE_FIELDS = "id,player_id,full_name,display_name,username,role,status,must_change_password,is_active";

export default function WordsmithDevHarness({ supabase }) {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session || null));
    const { data: sub } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => sub.subscription.unsubscribe();
  }, [supabase]);

  useEffect(() => {
    if (!supabase || !session?.user?.id) { setProfile(null); return; }
    supabase.from("profiles")
      .select(PROFILE_FIELDS)
      .eq("id", session.user.id)
      .maybeSingle()
      .then(({ data }) => setProfile(data));
  }, [supabase, session?.user?.id]);

  if (!supabase) {
    return <div className="app-shell"><main className="quiz-section"><div className="quiz-wrap">
      <div className="alert error" role="alert">Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in .env.local to run the dev harness.</div>
    </div></main></div>;
  }

  if (!session) {
    return <div className="app-shell"><main className="quiz-section"><div className="quiz-wrap">
      <div className="section-kicker">DEV HARNESS / EXISTING JAGS1 AUTH</div>
      <h2 style={{ font: '900 48px "Barlow Condensed", sans-serif', margin: "12px 0" }}>SIGN IN AS A SEASON 01 PLAYER</h2>
      <p style={{ color: "#a99e9b", fontSize: 12 }}>Uses the existing login-player Edge Function (Name + Username + Password). In production the host JAGS1 app passes its own session and profile.</p>
      {error && <div className="alert error" role="alert">{error}</div>}
      <form onSubmit={async e => {
        e.preventDefault(); setBusy(true); setError("");
        const { data, error: fnError } = await supabase.functions.invoke("login-player", {
          body: { name: name.trim(), username: username.trim(), password }
        });
        if (fnError || !data?.session?.access_token) {
          setError(data?.error || "Could not verify those details.");
        } else {
          const { error: sessionError } = await supabase.auth.setSession(data.session);
          if (sessionError) setError(sessionError.message);
        }
        setBusy(false);
      }} style={{ display: "grid", gap: 10, maxWidth: 380 }}>
        <input value={name} onChange={e => setName(e.target.value)} placeholder="Name" required style={{ padding: 12, background: "#100d0e", color: "#fff", border: "1px solid #493639" }} />
        <input value={username} onChange={e => setUsername(e.target.value)} placeholder="Username" required style={{ padding: 12, background: "#100d0e", color: "#fff", border: "1px solid #493639" }} />
        <input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Password" required style={{ padding: 12, background: "#100d0e", color: "#fff", border: "1px solid #493639" }} />
        <button className="button button-red" type="submit" disabled={busy}>{busy ? "SIGNING IN..." : "SIGN IN"}</button>
      </form>
    </div></main></div>;
  }

  if (!profile) return <div className="app-shell"><main className="quiz-section"><div className="quiz-wrap">Loading player profile...</div></main></div>;

  return <Wordsmith
    supabase={supabase}
    profile={profile}
    onSignOut={() => supabase.auth.signOut()}
  />;
}
