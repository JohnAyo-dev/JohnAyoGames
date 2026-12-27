import { useEffect, useState } from "react";
import { Link, Navigate, Route, Routes, useNavigate } from "react-router-dom";
import {
  ArrowRight, Award, CalendarDays, ChevronRight, Gamepad2,
  Globe2, LockKeyhole, Menu, ShieldCheck, Trophy, Users, X
} from "lucide-react";
import { isSupabaseConfigured, supabase } from "./supabase";

const games = [
  { n: "01", title: "Trivia", desc: "Knowledge, logic and quick thinking.", type: "INDIVIDUAL" },
  { n: "02", title: "Word puzzles", desc: "Decode clues. Find the hidden word.", type: "INDIVIDUAL" },
  { n: "03", title: "Draw & Guess", desc: "Turn strange prompts into sketches.", type: "MIXED" },
  { n: "04", title: "Impostor", desc: "Read the room. Find the outsider.", type: "GROUP" },
  { n: "05", title: "Scavenger Hunt", desc: "Follow clues and uncover the answer.", type: "INDIVIDUAL" },
  { n: "06", title: "Strategy games", desc: "Plan carefully. Outthink the field.", type: "MIXED" }
];

function Shell({ children }) {
  return <div className="app-shell">
    <header className="topbar">
      <Link to="/" className="brand"><span className="brand-mark">JG</span><span>JOHNAYO <b>GAMES</b></span></Link>
      <nav><a href="/#format">FORMAT</a><a href="/#games">GAMES</a><Link to="/register" className="nav-cta">REQUEST ACCESS <ArrowRight size={14}/></Link></nav>
    </header>
    {children}
    <footer><span>JOHNAYO GAMES <b>SEASON 01</b></span><span>DIFFERENT LOCATIONS. ONE LEADERBOARD.</span></footer>
  </div>;
}

function Home() {
  return <Shell>
    <main>
      <section className="hero">
        <div className="hero-noise"></div>
        <div className="hero-copy">
          <div className="eyebrow"><span className="live-dot"></span> SEASON 01 · REGISTRATION BY INVITATION</div>
          <h1>PLAY<br/><em>TO WIN.</em></h1>
          <p className="hero-sub">Seven days. Six game arenas. One ultimate champion.</p>
          <p className="hero-body">A week-long competition for friends across different locations and time zones. Play on your schedule. Climb the leaderboard. Earn your place in the final.</p>
          <div className="hero-actions">
            <Link className="button button-red" to="/register">REGISTER AS A PLAYER <ArrowRight size={17}/></Link>
            <a className="button button-ghost" href="#games">EXPLORE THE GAMES</a>
          </div>
          <div className="hero-meta"><span><CalendarDays size={15}/> DEC 28, 2026 – JAN 03, 2027</span><span><Globe2 size={15}/> ONLINE · ASYNCHRONOUS</span></div>
        </div>
        <div className="hero-side">
          <div className="season-stamp"><span>THE</span><strong>01</strong><span>INAUGURAL SEASON</span></div>
          <div className="vertical-label">THE ARENA IS OPEN</div>
        </div>
        <div className="hero-bottom"><span>01 / 07 — THE OPENING ROUND</span><span>SCROLL TO ENTER <ChevronRight size={14}/></span></div>
      </section>

      <section className="stats-strip">
        <div><strong>16–24</strong><span>PLAYER TARGET</span></div>
        <div><strong>07</strong><span>DAYS OF COMPETITION</span></div>
        <div><strong>06</strong><span>GAME CATEGORIES</span></div>
        <div><strong>01</strong><span>SEASON CHAMPION</span></div>
      </section>

      <section className="section" id="format">
        <div className="section-kicker">THE FORMAT / 001</div>
        <div className="section-heading"><h2>YOUR TIME.<br/><em>YOUR GAME.</em></h2><p>No need to be online at the same time. Challenges open for a set window, so players can compete from wherever they are.</p></div>
        <div className="format-grid">
          <article><span>01</span><LockKeyhole/><h3>PRIVATE ENTRY</h3><p>Players register with an invitation code. No open public sign-ups.</p></article>
          <article><span>02</span><Gamepad2/><h3>PLAY ON YOUR TIME</h3><p>Complete eligible challenges within their published deadlines.</p></article>
          <article><span>03</span><Trophy/><h3>CLIMB THE TABLE</h3><p>Earn verified points and follow your position on the leaderboard.</p></article>
        </div>
      </section>

      <section className="section games-section" id="games">
        <div className="section-kicker">THE ARENAS / 002</div>
        <div className="section-heading"><h2>SIX WAYS<br/><em>TO COMPETE.</em></h2><p>Different skills. Different formats. One overall individual ranking.</p></div>
        <div className="games-grid">{games.map(g => <article className="game-card" key={g.n}><div className="game-card-top"><span>{g.n}</span><span>{g.type}</span></div><h3>{g.title}</h3><p>{g.desc}</p><div className="card-line"></div></article>)}</div>
      </section>

      <section className="closing-cta">
        <div className="section-kicker">YOUR PLACE IS WAITING / 003</div>
        <h2>READY TO<br/><em>ENTER?</em></h2>
        <p>Have your invitation code ready. Registration takes only a few minutes.</p>
        <Link className="button button-red" to="/register">ENTER THE ARENA <ArrowRight size={17}/></Link>
      </section>
    </main>
  </Shell>;
}

function Register() {
  const navigate = useNavigate();
  const [form, setForm] = useState({
    display_name: "", username: "", email: "", password: "", age: "",
    country: "Nigeria", timezone: "Africa/Lagos", device: "Smartphone",
    availability: [], invite_code: ""
  });
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const update = (key, value) => setForm(old => ({ ...old, [key]: value }));
  const toggleAvailability = value => update(
    "availability",
    form.availability.includes(value)
      ? form.availability.filter(v => v !== value)
      : [...form.availability, value]
  );

  async function submit(e) {
    e.preventDefault();
    setError(""); setSuccess("");
    if (!isSupabaseConfigured) {
      setError("Registration is not connected yet. The tournament administrator must configure Supabase first.");
      return;
    }
    if (form.password.length < 8) {
      setError("Please use a password with at least 8 characters.");
      return;
    }
    setBusy(true);
    try {
      const { data, error: fnError } = await supabase.functions.invoke("register-player", {
        body: {
          display_name: form.display_name.trim(),
          username: form.username.trim(),
          email: form.email.trim().toLowerCase(),
          password: form.password,
          age: Number(form.age),
          country: form.country.trim(),
          timezone: form.timezone,
          device: form.device,
          availability: form.availability,
          invite_code: form.invite_code.trim()
        }
      });
      if (fnError) throw fnError;
      if (data?.error) throw new Error(data.error);
      setSuccess("Your registration has been received. You can now sign in.");
      if (photo && data?.user_id) {
        const { data: signIn, error: signInError } = await supabase.auth.signInWithPassword({
          email: form.email.trim().toLowerCase(), password: form.password
        });
        if (!signInError && signIn.user) {
          const ext = photo.name.split(".").pop().toLowerCase();
          const path = `${signIn.user.id}/avatar.${ext}`;
          const { error: uploadError } = await supabase.storage.from("avatars").upload(path, photo, {
            upsert: true, contentType: photo.type
          });
          if (!uploadError) {
            await supabase.from("profiles").update({ avatar_path: path }).eq("id", signIn.user.id);
          }
          await supabase.auth.signOut();
        }
      }
      setTimeout(() => navigate("/login"), 1400);
    } catch (err) {
      setError(err.message || "Registration failed. Please check your details and invitation code.");
    } finally {
      setBusy(false);
    }
  }

  return <Shell><main className="form-page">
    <div className="form-intro"><div className="section-kicker">PLAYER ENTRY / SEASON 01</div><h1>CLAIM YOUR<br/><em>PLACE.</em></h1><p>Registration is invitation-only. Complete your player details to enter JohnAyo Games.</p><div className="form-note"><ShieldCheck size={17}/> Your personal details are not displayed on the public leaderboard.</div></div>
    <form className="registration-form" onSubmit={submit}>
      <div className="form-title"><span>01 / PLAYER REGISTRATION</span><span>ALL FIELDS REQUIRED UNLESS MARKED OPTIONAL</span></div>
      <div className="field-grid">
        <label>DISPLAY NAME<input required maxLength="60" value={form.display_name} onChange={e=>update("display_name",e.target.value)} placeholder="What should we call you?"/></label>
        <label>PLAYER USERNAME<input required minLength="3" maxLength="20" pattern="[A-Za-z0-9_]+" value={form.username} onChange={e=>update("username",e.target.value)} placeholder="e.g. ayo_plays"/></label>
        <label>EMAIL ADDRESS<input required type="email" value={form.email} onChange={e=>update("email",e.target.value)} placeholder="you@example.com"/></label>
        <label>PASSWORD<input required type="password" minLength="8" autoComplete="new-password" value={form.password} onChange={e=>update("password",e.target.value)} placeholder="At least 8 characters"/></label>
        <label>AGE<input required type="number" min="13" max="110" value={form.age} onChange={e=>update("age",e.target.value)} placeholder="Your age"/></label>
        <label>COUNTRY<input required value={form.country} onChange={e=>update("country",e.target.value)} placeholder="Country of residence"/></label>
        <label>TIME ZONE<select value={form.timezone} onChange={e=>update("timezone",e.target.value)}><option value="Africa/Lagos">West Africa Time (WAT)</option><option value="Europe/London">UK (GMT/BST)</option><option value="Europe/Paris">Central Europe</option><option value="America/New_York">US Eastern</option><option value="America/Chicago">US Central</option><option value="America/Los_Angeles">US Pacific</option><option value="Asia/Dubai">Gulf Standard Time</option><option value="Other">Other (tell an organiser)</option></select></label>
        <label>PRIMARY DEVICE<select value={form.device} onChange={e=>update("device",e.target.value)}><option>Smartphone</option><option>Tablet</option><option>Laptop</option><option>Desktop</option><option>Multiple devices</option></select></label>
      </div>
      <label className="full-field">WHEN ARE YOU GENERALLY AVAILABLE? <span className="optional">SELECT ALL THAT APPLY</span>
        <div className="choice-row">{["Morning","Afternoon","Evening","Late night","Weekends"].map(v=><label className="choice" key={v}><input type="checkbox" checked={form.availability.includes(v)} onChange={()=>toggleAvailability(v)}/>{v}</label>)}</div>
      </label>
      <label className="full-field">PROFILE PHOTO <span className="optional">OPTIONAL</span>
        <input className="file-input" type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>setPhoto(e.target.files?.[0] || null)}/>
        <small>JPG, PNG or WebP. Maximum 3 MB. You can add one later.</small>
      </label>
      <label className="full-field invite-field">INVITATION CODE<input required autoCapitalize="characters" value={form.invite_code} onChange={e=>update("invite_code",e.target.value.toUpperCase())} placeholder="ENTER YOUR PRIVATE INVITE CODE"/></label>
      <p className="consent">By registering, you agree to follow the tournament rules. Your username, avatar (if provided), scores and achievements may appear on the tournament leaderboard. Your email and age remain private.</p>
      {error && <div className="alert error">{error}</div>}
      {success && <div className="alert success">{success}</div>}
      <button className="button button-red submit-button" disabled={busy}>{busy ? "SUBMITTING..." : "SUBMIT REGISTRATION"} <ArrowRight size={17}/></button>
      <p className="login-hint">Already registered? <Link to="/login">Sign in</Link></p>
    </form>
  </main></Shell>;
}

function Login() {
  const [email,setEmail] = useState("");
  const [password,setPassword] = useState("");
  const [error,setError] = useState("");
  const [busy,setBusy] = useState(false);
  const navigate = useNavigate();

  async function submit(e) {
    e.preventDefault(); setBusy(true); setError("");
    if (!isSupabaseConfigured) { setError("Supabase is not configured yet."); setBusy(false); return; }
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) setError(error.message);
    else navigate("/dashboard");
    setBusy(false);
  }
  return <Shell><main className="login-page"><div className="section-kicker">PLAYER ACCESS / 004</div><h1>WELCOME<br/><em>BACK.</em></h1><form className="login-form" onSubmit={submit}>
    <label>EMAIL ADDRESS<input type="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label>
    <label>PASSWORD<input type="password" required value={password} onChange={e=>setPassword(e.target.value)}/></label>
    {error && <div className="alert error">{error}</div>}
    <button className="button button-red" disabled={busy}>{busy?"SIGNING IN...":"SIGN IN"} <ArrowRight size={17}/></button>
  </form></main></Shell>;
}

function Dashboard() {
  const [user,setUser] = useState(null);
  const [profile,setProfile] = useState(null);
  const [loading,setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    if (!supabase) { setLoading(false); return; }
    supabase.auth.getUser().then(async ({data}) => {
      if (!data.user) { navigate("/login"); return; }
      setUser(data.user);
      const {data: p} = await supabase.from("profiles").select("display_name,username,avatar_path,role").eq("id",data.user.id).single();
      setProfile(p);
      setLoading(false);
    });
  }, [navigate]);

  async function signOut() { await supabase.auth.signOut(); navigate("/"); }
  if (loading) return <Shell><main className="login-page"><p>LOADING PLAYER PROFILE...</p></main></Shell>;
  return <Shell><main className="dashboard-page">
    <div className="section-kicker">PLAYER DASHBOARD / 005</div>
    <h1>YOUR ARENA.</h1>
    <div className="dashboard-card"><div><span className="section-kicker">PLAYER IDENTITY</span><h2>{profile?.display_name || "Player"}</h2><p>@{profile?.username || user?.email}</p></div><span className="player-tag">SEASON 01</span></div>
    <div className="dashboard-grid"><article><Trophy/><strong>—</strong><span>TOURNAMENT POINTS</span></article><article><Award/><strong>—</strong><span>CURRENT RANK</span></article><article><Gamepad2/><strong>0</strong><span>CHALLENGES PLAYED</span></article></div>
    <div className="empty-state"><LockKeyhole/><h3>THE FIRST CHALLENGE IS ALMOST HERE.</h3><p>Your active games and submissions will appear here when the tournament administrator publishes them.</p></div>
    <button className="button button-ghost" onClick={signOut}>SIGN OUT</button>
  </main></Shell>;
}

function NotFound() { return <Shell><main className="login-page"><h1>404<br/><em>OUT OF BOUNDS.</em></h1><Link className="button button-red" to="/">RETURN HOME</Link></main></Shell>; }

export default function App() {
  return <Routes>
    <Route path="/" element={<Home/>}/>
    <Route path="/register" element={<Register/>}/>
    <Route path="/login" element={<Login/>}/>
    <Route path="/dashboard" element={<Dashboard/>}/>
    <Route path="*" element={<NotFound/>}/>
  </Routes>;
}