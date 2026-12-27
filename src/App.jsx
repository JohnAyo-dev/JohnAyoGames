import { useEffect, useMemo, useState } from "react";
import { Link, Navigate, Route, Routes, useNavigate } from "react-router-dom";
import {
  ArrowLeft, ArrowRight, Award, CalendarDays, ChevronRight, Gamepad2,
  Globe2, LockKeyhole, ShieldCheck, Trophy, Users
} from "lucide-react";
import { isSupabaseConfigured, supabase, supabasePublishableKey, supabaseUrl } from "./supabase";

const games = [
  { n: "01", title: "Trivia", desc: "Knowledge, logic and quick thinking.", type: "INDIVIDUAL" },
  { n: "02", title: "Word puzzles", desc: "Decode clues. Find the hidden word.", type: "INDIVIDUAL" },
  { n: "03", title: "Draw & Guess", desc: "Turn strange prompts into sketches.", type: "MIXED" },
  { n: "04", title: "Impostor", desc: "Read the room. Find the outsider.", type: "GROUP" },
  { n: "05", title: "Scavenger Hunt", desc: "Follow clues and uncover the answer.", type: "INDIVIDUAL" },
  { n: "06", title: "Strategy games", desc: "Plan carefully. Outthink the field.", type: "MIXED" }
];

const AGE_RANGES = ["13-15", "16-17", "18-24", "25-34", "35 or older"];
const AGE_RANGE_MAP = { "13-15": "13-15", "16-17": "16-17", "18-24": "18-24", "25-34": "25-34", "35 or older": "35+" };
const EXPERIENCE_OPTIONS = [
  { value: "yes_a_lot", label: "Yes, a lot" },
  { value: "yes_some", label: "Yes, some" },
  { value: "not_really", label: "Not really" }
];
const AVATAR_CHOICES = [
  { value: "initials", label: "Initials avatar" },
  { value: "default", label: "JohnAyo default avatar" },
  { value: "whatsapp_photo", label: "I will send my photo on WhatsApp" }
];
const DEVICE_OPTIONS = ["PC", "Laptop", "Mobile", "Console", "Browser only"];
const TIMEZONES = [
  { value: "Africa/Lagos", label: "West Africa Time (WAT)" },
  { value: "Europe/London", label: "UK (GMT/BST)" },
  { value: "Europe/Paris", label: "Central Europe (CET/CEST)" },
  { value: "America/New_York", label: "US Eastern" },
  { value: "America/Chicago", label: "US Central" },
  { value: "America/Los_Angeles", label: "US Pacific" },
  { value: "Asia/Dubai", label: "Gulf Standard Time" },
  { value: "Africa/Johannesburg", label: "South Africa (SAST)" },
  { value: "Africa/Nairobi", label: "East Africa Time (EAT)" },
  { value: "Other", label: "Other (tell an organiser)" }
];
const AVAILABILITY_OPTIONS = ["Morning", "Afternoon", "Evening", "Late night", "Weekends only"];
const GAME_INTERESTS = ["Shooter", "Racing", "Fighting", "Sports", "Strategy", "Arena survival", "Stealth / heist", "Other"];
const STRENGTHS = ["Reflexes", "Strategy", "Speed", "Teamwork", "Puzzle solving"];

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
          <div className="eyebrow"><span className="live-dot"></span> SEASON 01 — REGISTRATION BY INVITATION</div>
          <h1>PLAY<br/><em>TO WIN.</em></h1>
          <p className="hero-sub">Seven days. Six game arenas. One ultimate champion.</p>
          <p className="hero-body">A week-long competition for friends across different locations and time zones. Play on your schedule. Climb the leaderboard. Earn your place in the final.</p>
          <div className="hero-actions">
            <Link className="button button-red" to="/register">REGISTER AS A PLAYER <ArrowRight size={17}/></Link>
            <a className="button button-ghost" href="#games">EXPLORE THE GAMES</a>
          </div>
          <div className="hero-meta"><span><CalendarDays size={15}/> DEC 28, 2026 - JAN 03, 2027</span><span><Globe2 size={15}/> ONLINE — ASYNCHRONOUS</span></div>
        </div>
        <div className="hero-side">
          <div className="season-stamp"><span>THE</span><strong>01</strong><span>INAUGURAL SEASON</span></div>
          <div className="vertical-label">THE ARENA IS OPEN</div>
        </div>
        <div className="hero-bottom"><span>01 / 07 — THE OPENING ROUND</span><span>SCROLL TO ENTER <ChevronRight size={14}/></span></div>
      </section>

      <section className="stats-strip">
        <div><strong>16-24</strong><span>PLAYER TARGET</span></div>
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

const STEPS = [
  { id: "A", label: "Personal information" },
  { id: "B", label: "Player identity" },
  { id: "C", label: "Device & availability" },
  { id: "D", label: "Gaming preferences" },
  { id: "E", label: "Tournament agreement" }
];

function Register() {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [form, setForm] = useState({
    full_name: "",
    age_range: "",
    country: "",
    city: "",
    whatsapp_number: "",
    username: "",
    avatar_choice: "initials",
    experience: "",
    primary_device: "",
    internet_reliability: "",
    timezone: "Africa/Lagos",
    availability: [],
    live_session_availability: "",
    games_of_interest: [],
    team_preference: "",
    strongest_area: "",
    favourite_game: "",
    competitiveness: 3,
    email: "",
    password: "",
    invite_code: "",
    agree_rules: false,
    agree_cheating: false,
    agree_respect: false,
    agree_leaderboard: false,
    photo_consent: ""
  });
  const [photo, setPhoto] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const update = (key, value) => setForm(old => ({ ...old, [key]: value }));
  const toggleInList = (key, value) => update(key, form[key].includes(value) ? form[key].filter(v => v !== value) : [...form[key], value]);

  const turnstileSiteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY;

  useEffect(() => {
    if (step !== 4 || !turnstileSiteKey) return;
    let widgetId = null;
    const render = () => {
      const el = document.querySelector(".cf-turnstile");
      if (el && window.turnstile && widgetId === null) {
        try { widgetId = window.turnstile.render(el, { sitekey: turnstileSiteKey }); } catch {}
      }
    };
    render();
    const t = setInterval(render, 400);
    return () => { clearInterval(t); if (widgetId !== null && window.turnstile) { try { window.turnstile.remove(widgetId); } catch {} } };
  }, [step, turnstileSiteKey]);

  function validateStep(s) {
    if (s === 0) {
      if (!form.full_name.trim()) return "Please enter your full name.";
      if (!form.age_range) return "Please select an age range.";
      if (!form.country.trim()) return "Please enter your country of residence.";
      if (!form.whatsapp_number.trim() || form.whatsapp_number.trim().length < 7) return "Please enter your WhatsApp number with country code.";
      if (!form.email.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) return "Please enter a valid email address.";
      if (!form.password || form.password.length < 8) return "Password must be at least 8 characters.";
      if (photo) {
        const okTypes = ["image/png", "image/jpeg", "image/webp"];
        if (!okTypes.includes(photo.type)) return "Profile photo must be PNG, JPG or WebP.";
        if (photo.size > 2 * 1024 * 1024) return "Profile photo must be 2 MB or smaller.";
      }
    }
    if (s === 1) {
      if (!/^[A-Za-z0-9_]{3,20}$/.test(form.username.trim())) return "Username must be 3-20 letters, numbers or underscores.";
      if (!form.experience) return "Please select your experience with online games.";
    }
    if (s === 2) {
      if (!form.primary_device) return "Please select your primary device.";
      if (!form.internet_reliability) return "Please select your internet reliability.";
      if (!form.timezone) return "Please select your time zone.";
      if (form.availability.length === 0) return "Please select at least one availability option.";
      if (!form.live_session_availability) return "Please answer the live session question.";
    }
    if (s === 3) {
      if (form.games_of_interest.length === 0) return "Please select at least one game interest.";
      if (!form.team_preference) return "Please answer the team preference question.";
      if (!form.strongest_area) return "Please select your strongest area.";
      if (!form.favourite_game.trim()) return "Please enter the game you are particularly good at.";
      if (!form.competitiveness) return "Please rate how competitive you are.";
    }
    if (s === 4) {
      if (!form.invite_code.trim()) return "Please enter your invitation code.";
      if (!form.agree_rules || !form.agree_cheating || !form.agree_respect || !form.agree_leaderboard) {
        return "You must agree to all four tournament rules before registering.";
      }
      if (photo && !form.photo_consent) return "Please answer the photo consent question (shown because you uploaded a photo).";
    }
    return "";
  }

  function next() {
    const msg = validateStep(step);
    if (msg) { setError(msg); return; }
    setError("");
    setStep(s => Math.min(s + 1, STEPS.length - 1));
  }
  function back() { setError(""); setStep(s => Math.max(s - 1, 0)); }

  async function submit(e) {
    e.preventDefault();
    setError(""); setSuccess("");
    const msg = validateStep(4);
    if (msg) { setError(msg); return; }
    if (!isSupabaseConfigured) {
      setError("Registration is not connected yet. Add VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY in Vercel (Project Settings → Environment Variables) and redeploy.");
      return;
    }

    // Read Turnstile token if widget is present
    let captchaToken = "";
    if (turnstileSiteKey && window.turnstile) {
      try { captchaToken = window.turnstile.getResponse() || ""; } catch { captchaToken = ""; }
      if (!captchaToken) { setError("Please complete the CAPTCHA verification."); return; }
    }

    setBusy(true);
    try {
      const payload = {
        full_name: form.full_name.trim(),
        username: form.username.trim(),
        email: form.email.trim().toLowerCase(),
        password: form.password,
        age_range: AGE_RANGE_MAP[form.age_range] || form.age_range,
        country: form.country.trim(),
        city: form.city.trim(),
        whatsapp_number: form.whatsapp_number.trim(),
        timezone: form.timezone,
        primary_device: form.primary_device,
        availability: form.availability,
        experience: form.experience,
        internet_reliability: form.internet_reliability,
        live_session_availability: form.live_session_availability,
        games_of_interest: form.games_of_interest,
        team_preference: form.team_preference,
        strongest_area: form.strongest_area,
        favourite_game: form.favourite_game.trim(),
        competitiveness: Number(form.competitiveness),
        avatar_choice: form.avatar_choice,
        photo_consent: form.photo_consent === "yes",
        invite_code: form.invite_code.trim(),
        captcha_token: captchaToken,
        agreements: {
          rules: form.agree_rules,
          cheating: form.agree_cheating,
          respect: form.agree_respect,
          leaderboard: form.agree_leaderboard
        }
      };

      // Use direct fetch so we can surface clear "function not reachable" errors
      const fnUrl = `${supabaseUrl}/functions/v1/register-player`;
      let res;
      try {
        res = await fetch(fnUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "apikey": supabasePublishableKey,
            "Authorization": `Bearer ${supabasePublishableKey}`
          },
          body: JSON.stringify(payload)
        });
      } catch (networkErr) {
        throw new Error("Could not reach the registration service. Check that the 'register-player' Edge Function is deployed and your Supabase URL is correct.");
      }
      let data = null;
      try { data = await res.json(); } catch { data = null; }
      if (!res.ok) {
        const msg = data?.error || (res.status === 404
          ? "Registration service not found. The 'register-player' Edge Function may not be deployed yet."
          : `Registration failed (${res.status}). Please try again.`);
        throw new Error(msg);
      }
      if (data?.error) throw new Error(data.error);

      setSuccess("Your registration has been received. You can now sign in.");

      // Optional avatar upload after registration (uses the user's own session)
      if (photo && data?.user_id) {
        const { data: signIn, error: signInError } = await supabase.auth.signInWithPassword({
          email: form.email.trim().toLowerCase(), password: form.password
        });
        if (!signInError && signIn.user) {
          const ext = (photo.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
          const path = `${signIn.user.id}/avatar.${ext || "jpg"}`;
          const { error: uploadError } = await supabase.storage.from("avatars").upload(path, photo, {
            upsert: true, contentType: photo.type
          });
          if (!uploadError) {
            await supabase.from("profiles").update({ avatar_path: path }).eq("id", signIn.user.id);
          }
          await supabase.auth.signOut();
        }
      }

      if (window.turnstile) { try { window.turnstile.reset(); } catch {} }
      setTimeout(() => navigate("/login"), 1600);
    } catch (err) {
      setError(err.message || "Registration failed. Please check your details and invitation code.");
      if (window.turnstile) { try { window.turnstile.reset(); } catch {} }
    } finally {
      setBusy(false);
    }
  }

  const progress = ((step + 1) / STEPS.length) * 100;

  return <Shell><main className="form-page">
    <div className="form-intro">
      <div className="section-kicker">PLAYER ENTRY / SEASON 01</div>
      <h1>CLAIM YOUR<br/><em>PLACE.</em></h1>
      <p>Registration is invitation-only. Complete your player details to enter JohnAyo Games.</p>
      <div className="form-note"><ShieldCheck size={17}/> Your personal details are not displayed on the public leaderboard.</div>
      <div className="step-list">
        {STEPS.map((s, i) => (
          <div key={s.id} className={"step-item" + (i === step ? " active" : "") + (i < step ? " done" : "")}>
            <span className="step-id">{s.id}</span><span>{s.label}</span>
          </div>
        ))}
      </div>
    </div>

    <form className="registration-form" onSubmit={submit}>
      <div className="form-title"><span>SECTION {STEPS[step].id} / {STEPS[step].label.toUpperCase()}</span><span>STEP {step + 1} OF {STEPS.length}</span></div>
      <div className="step-progress"><div className="step-progress-bar" style={{ width: `${progress}%` }}></div></div>

      {step === 0 && <>
        <div className="field-grid">
          <label>FULL NAME *<input required maxLength="80" value={form.full_name} onChange={e=>update("full_name",e.target.value)} placeholder="Your full name"/></label>
          <label>AGE RANGE *<select required value={form.age_range} onChange={e=>update("age_range",e.target.value)}>
            <option value="">Select age range</option>
            {AGE_RANGES.map(a => <option key={a} value={a}>{a}</option>)}
          </select></label>
          <label>COUNTRY OF RESIDENCE *<input required value={form.country} onChange={e=>update("country",e.target.value)} placeholder="Country"/></label>
          <label>CITY <span className="optional">OPTIONAL</span><input value={form.city} onChange={e=>update("city",e.target.value)} placeholder="City"/></label>
          <label>WHATSAPP NUMBER (WITH COUNTRY CODE) *<input required value={form.whatsapp_number} onChange={e=>update("whatsapp_number",e.target.value)} placeholder="e.g. +234 801 234 5678"/></label>
          <label>EMAIL ADDRESS *<input required type="email" value={form.email} onChange={e=>update("email",e.target.value)} placeholder="you@example.com"/></label>
          <label>PASSWORD *<input required type="password" minLength="8" value={form.password} onChange={e=>update("password",e.target.value)} placeholder="At least 8 characters"/></label>
        </div>
        <label className="full-field">PROFILE PHOTO <span className="optional">OPTIONAL (PNG, JPG or WEBP, MAX 2 MB)</span>
          <input className="file-input" type="file" accept="image/png,image/jpeg,image/webp" onChange={e=>setPhoto(e.target.files?.[0] || null)}/>
          <small>You can also choose to send your photo on WhatsApp in the next step.</small>
        </label>
      </>}

      {step === 1 && <>
        <div className="field-grid">
          <label>PREFERRED GAMING USERNAME *<input required minLength="3" maxLength="20" pattern="[A-Za-z0-9_]+" value={form.username} onChange={e=>update("username",e.target.value)} placeholder="3-20 letters, numbers or underscores"/></label>
          <label>CHOOSE AN AVATAR <span className="optional">OPTIONAL</span>
            <select value={form.avatar_choice} onChange={e=>update("avatar_choice",e.target.value)}>
              {AVATAR_CHOICES.map(a => <option key={a.value} value={a.value}>{a.label}</option>)}
            </select>
          </label>
        </div>
        <label className="full-field">EXPERIENCE WITH ONLINE GAMES *
          <div className="choice-row">
            {EXPERIENCE_OPTIONS.map(o => <label className="choice" key={o.value}><input type="radio" name="experience" checked={form.experience===o.value} onChange={()=>update("experience",o.value)}/>{o.label}</label>)}
          </div>
        </label>
      </>}

      {step === 2 && <>
        <div className="field-grid">
          <label>PRIMARY DEVICE *<select required value={form.primary_device} onChange={e=>update("primary_device",e.target.value)}>
            <option value="">Select device</option>
            {DEVICE_OPTIONS.map(d => <option key={d} value={d}>{d}</option>)}
          </select></label>
          <label>RELIABLE INTERNET *<select required value={form.internet_reliability} onChange={e=>update("internet_reliability",e.target.value)}>
            <option value="">Select one</option>
            <option value="yes">Yes</option><option value="sometimes">Sometimes</option><option value="no">No</option>
          </select></label>
          <label>TIME ZONE *<select required value={form.timezone} onChange={e=>update("timezone",e.target.value)}>
            {TIMEZONES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
          </select></label>
          <label>CAN YOU OCCASIONALLY ATTEND LIVE SESSIONS? *<select required value={form.live_session_availability} onChange={e=>update("live_session_availability",e.target.value)}>
            <option value="">Select one</option><option value="yes">Yes</option><option value="no">No</option>
          </select></label>
        </div>
        <label className="full-field">AVAILABILITY * <span className="optional">SELECT ALL THAT APPLY</span>
          <div className="choice-row">{AVAILABILITY_OPTIONS.map(v=><label className="choice" key={v}><input type="checkbox" checked={form.availability.includes(v)} onChange={()=>toggleInList("availability",v)}/>{v}</label>)}</div>
        </label>
      </>}

      {step === 3 && <>
        <label className="full-field">GAMES THAT INTEREST YOU MOST * <span className="optional">SELECT ALL THAT APPLY</span>
          <div className="choice-row">{GAME_INTERESTS.map(v=><label className="choice" key={v}><input type="checkbox" checked={form.games_of_interest.includes(v)} onChange={()=>toggleInList("games_of_interest",v)}/>{v}</label>)}</div>
        </label>
        <div className="field-grid" style={{marginTop:20}}>
          <label>COMFORTABLE PLAYING IN TEAMS? *<select required value={form.team_preference} onChange={e=>update("team_preference",e.target.value)}>
            <option value="">Select one</option><option value="yes">Yes</option><option value="no">No</option>
          </select></label>
          <label>STRONGEST AREA *<select required value={form.strongest_area} onChange={e=>update("strongest_area",e.target.value)}>
            <option value="">Select one</option>
            {STRENGTHS.map(s => <option key={s} value={s}>{s}</option>)}
          </select></label>
          <label>THE GAME YOU ARE PARTICULARLY GOOD AT *<input required value={form.favourite_game} onChange={e=>update("favourite_game",e.target.value)} placeholder="e.g. Chess, CODM, FIFA..."/></label>
          <label>HOW COMPETITIVE ARE YOU? *
            <div className="scale-row">
              {[1,2,3,4,5].map(n => (
                <label key={n} className={"scale-option" + (Number(form.competitiveness)===n ? " active":"")}>
                  <input type="radio" name="competitiveness" checked={Number(form.competitiveness)===n} onChange={()=>update("competitiveness",n)}/>
                  <span>{n}</span>
                </label>
              ))}
            </div>
            <small className="scale-labels"><span>Just for fun</span><span>Very competitive</span></small>
          </label>
        </div>
      </>}

      {step === 4 && <>
        <label className="full-field invite-field">INVITATION CODE *<input required autoCapitalize="characters" value={form.invite_code} onChange={e=>update("invite_code",e.target.value.toUpperCase())} placeholder="ENTER YOUR PRIVATE INVITE CODE"/></label>

        <div className="full-field">
          <div className="section-kicker" style={{marginBottom:12}}>TOURNAMENT AGREEMENT (ALL REQUIRED)</div>
          <div className="agreement-list">
            <label className="agreement-item"><input type="checkbox" checked={form.agree_rules} onChange={e=>update("agree_rules",e.target.checked)}/><span>I agree to follow the tournament rules.</span></label>
            <label className="agreement-item"><input type="checkbox" checked={form.agree_cheating} onChange={e=>update("agree_cheating",e.target.checked)}/><span>I understand that cheating or impersonation can result in disqualification.</span></label>
            <label className="agreement-item"><input type="checkbox" checked={form.agree_respect} onChange={e=>update("agree_respect",e.target.checked)}/><span>I agree to respectful interaction with other participants.</span></label>
            <label className="agreement-item"><input type="checkbox" checked={form.agree_leaderboard} onChange={e=>update("agree_leaderboard",e.target.checked)}/><span>I understand that my public gaming username and tournament scores may appear on the leaderboard.</span></label>
          </div>
        </div>

        {photo && <label className="full-field">PHOTO CONSENT (REQUIRED BECAUSE YOU UPLOADED A PHOTO) *
          <div className="choice-row">
            <label className="choice"><input type="radio" name="photo_consent" checked={form.photo_consent==="yes"} onChange={()=>update("photo_consent","yes")}/>Yes, I consent to my profile photo being used as my tournament avatar</label>
            <label className="choice"><input type="radio" name="photo_consent" checked={form.photo_consent==="no"} onChange={()=>update("photo_consent","no")}/>No</label>
          </div>
        </label>}

        {turnstileSiteKey ? (
          <div className="full-field">
            <div className="cf-turnstile" data-sitekey={turnstileSiteKey}></div>
            <small>Protected by Cloudflare Turnstile.</small>
          </div>
        ) : (
          <div className="form-note" style={{marginTop:16}}><ShieldCheck size={15}/> CAPTCHA is not configured (set VITE_TURNSTILE_SITE_KEY). Enable it before public launch.</div>
        )}
      </>}

      {error && <div className="alert error">{error}</div>}
      {success && <div className="alert success">{success}</div>}

      <div className="form-nav">
        {step > 0 ? <button type="button" className="button button-ghost" onClick={back}><ArrowLeft size={16}/> BACK</button> : <span></span>}
        {step < STEPS.length - 1
          ? <button type="button" className="button button-red" onClick={next}>NEXT <ArrowRight size={16}/></button>
          : <button className="button button-red submit-button" disabled={busy}>{busy ? "SUBMITTING..." : "SUBMIT REGISTRATION"} <ArrowRight size={17}/></button>}
      </div>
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
    if (!isSupabaseConfigured) { setError("Supabase is not configured yet. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY."); setBusy(false); return; }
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
    <p className="login-hint">New player? <Link to="/register">Register with an invitation code</Link></p>
  </form></main></Shell>;
}

function useCurrentProfile() {
  const [state, setState] = useState({ loading: true, user: null, profile: null, error: "" });
  useEffect(() => {
    if (!supabase) { setState({ loading: false, user: null, profile: null, error: "Supabase not configured." }); return; }
    (async () => {
      const { data } = await supabase.auth.getUser();
      if (!data.user) { setState({ loading: false, user: null, profile: null, error: "" }); return; }
      const { data: p, error } = await supabase.from("profiles")
        .select("display_name,username,avatar_path,role,is_active,full_name")
        .eq("id", data.user.id).single();
      setState({ loading: false, user: data.user, profile: p || null, error: error?.message || "" });
    })();
  }, []);
  return state;
}

function Dashboard() {
  const { loading, user, profile } = useCurrentProfile();
  const navigate = useNavigate();

  async function signOut() { await supabase.auth.signOut(); navigate("/"); }
  if (loading) return <Shell><main className="login-page"><p>LOADING PLAYER PROFILE...</p></main></Shell>;
  if (!user) return <Navigate to="/login" replace />;
  return <Shell><main className="dashboard-page">
    <div className="section-kicker">PLAYER DASHBOARD / 005</div>
    <h1>YOUR ARENA.</h1>
    <div className="dashboard-card">
      <div>
        <span className="section-kicker">PLAYER IDENTITY</span>
        <h2>{profile?.display_name || profile?.full_name || "Player"}</h2>
        <p>@{profile?.username || user?.email}</p>
      </div>
      <div style={{display:"flex",gap:10,alignItems:"center"}}>
        {profile?.role === "admin" && <Link className="button button-ghost" to="/admin">ADMIN</Link>}
        <span className="player-tag">SEASON 01</span>
      </div>
    </div>
    <div className="dashboard-grid">
      <article><Trophy/><strong>-</strong><span>TOURNAMENT POINTS</span></article>
      <article><Award/><strong>-</strong><span>CURRENT RANK</span></article>
      <article><Gamepad2/><strong>0</strong><span>CHALLENGES PLAYED</span></article>
    </div>
    <div className="empty-state"><LockKeyhole/><h3>THE FIRST CHALLENGE IS ALMOST HERE.</h3><p>Your active games and submissions will appear here when the tournament administrator publishes them.</p></div>
    <button className="button button-ghost" onClick={signOut}>SIGN OUT</button>
  </main></Shell>;
}

function Admin() {
  const { loading, user, profile } = useCurrentProfile();
  const navigate = useNavigate();
  const [players, setPlayers] = useState([]);
  const [gamesList, setGamesList] = useState([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");
  const [scoreForm, setScoreForm] = useState({ player_id: "", game_id: "", points: "", placement: "", notes: "" });
  const [newGame, setNewGame] = useState({ slug: "", title: "", category: "Trivia", day_number: 1, max_points: 100, status: "draft" });

  async function loadAll() {
    setBusy(true); setErr(""); setMsg("");
    const [pRes, gRes] = await Promise.all([
      supabase.from("profiles").select("id,full_name,display_name,username,whatsapp_number,country,age_range,primary_device,is_active,role,created_at").order("created_at", { ascending: true }),
      supabase.from("games").select("id,slug,title,category,day_number,status,max_points").order("day_number", { ascending: true }).order("title")
    ]);
    if (pRes.error) setErr(pRes.error.message); else setPlayers(pRes.data || []);
    if (gRes.error) setErr(prev => prev || gRes.error.message); else setGamesList(gRes.data || []);
    setBusy(false);
  }

  useEffect(() => { if (profile?.role === "admin") loadAll(); }, [profile?.role]);

  async function toggleActive(player) {
    setErr(""); setMsg("");
    const { error } = await supabase.from("profiles").update({ is_active: !player.is_active }).eq("id", player.id);
      if (error) setErr(error.message); else { setMsg(`Updated ${player.username}.`); loadAll(); }
  }

  async function createGame(e) {
    e.preventDefault(); setErr(""); setMsg("");
    const payload = {
      slug: newGame.slug.trim().toLowerCase(),
      title: newGame.title.trim(),
      category: newGame.category,
      day_number: Number(newGame.day_number),
      max_points: Number(newGame.max_points),
      status: newGame.status
    };
    const { error } = await supabase.from("games").insert(payload);
    if (error) setErr(error.message); else { setMsg("Game created."); setNewGame({ slug:"", title:"", category:"Trivia", day_number:1, max_points:100, status:"draft" }); loadAll(); }
  }

  async function submitScore(e) {
    e.preventDefault(); setErr(""); setMsg("");
    if (!scoreForm.player_id || !scoreForm.game_id) { setErr("Select a player and a game."); return; }
    const points = Number(scoreForm.points);
    if (!Number.isInteger(points) || points < 0 || points > 100) { setErr("Points must be 0-100."); return; }
    const row = {
      game_id: scoreForm.game_id,
      player_id: scoreForm.player_id,
      points,
      placement: scoreForm.placement ? Number(scoreForm.placement) : null,
      notes: scoreForm.notes || null,
      verified_by: user.id,
      verified_at: new Date().toISOString()
    };
    const { error } = await supabase.from("scores").upsert(row, { onConflict: "game_id,player_id" });
    if (error) setErr(error.message); else { setMsg("Score saved."); setScoreForm({ player_id:"", game_id:"", points:"", placement:"", notes:"" }); }
  }

  async function signOut() { await supabase.auth.signOut(); navigate("/"); }

  if (loading) return <Shell><main className="login-page"><p>LOADING...</p></main></Shell>;
  if (!user) return <Navigate to="/login" replace />;
  if (profile?.role !== "admin") return <Shell><main className="login-page"><div className="section-kicker">ACCESS DENIED</div><h1>ADMIN<br/><em>ONLY.</em></h1><p style={{color:"#a99e9b"}}>This page is for tournament organisers. Admin roles are assigned manually in the database.</p><Link className="button button-ghost" to="/dashboard">Back to dashboard</Link></main></Shell>;

  return <Shell><main className="admin-page">
    <div className="section-kicker">ORGANISER / ADMIN</div>
    <div className="admin-header"><h1>SEASON 01 CONTROL</h1><div style={{display:"flex",gap:10}}><button className="button button-ghost" onClick={loadAll} disabled={busy}>{busy?"REFRESHING...":"REFRESH"}</button><button className="button button-ghost" onClick={signOut}>SIGN OUT</button></div></div>
    {err && <div className="alert error">{err}</div>}
    {msg && <div className="alert success">{msg}</div>}

    <section className="admin-section">
      <h2>Registrations ({players.length})</h2>
      <div className="table-wrap">
        <table className="admin-table">
          <thead><tr><th>Name</th><th>Username</th><th>WhatsApp</th><th>Country</th><th>Age</th><th>Device</th><th>Status</th><th>Action</th></tr></thead>
          <tbody>
            {players.map(p => (
              <tr key={p.id}>
                <td>{p.full_name || p.display_name}</td>
                <td>@{p.username}</td>
                <td>{p.whatsapp_number || "-"}</td>
                <td>{p.country || "-"}</td>
                <td>{p.age_range || "-"}</td>
                <td>{p.primary_device || "-"}</td>
                <td>{p.role === "admin" ? "admin" : (p.is_active ? "active" : "inactive")}</td>
                <td>{p.role !== "admin" && <button className="link-btn" onClick={()=>toggleActive(p)}>{p.is_active ? "Deactivate" : "Activate"}</button>}</td>
              </tr>
            ))}
            {players.length === 0 && <tr><td colSpan="8" style={{color:"#a99e9b"}}>No registrations yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </section>

    <div className="admin-grid">
      <section className="admin-section">
        <h2>Create / register a game</h2>
        <form className="admin-form" onSubmit={createGame}>
          <label>Slug<input required value={newGame.slug} onChange={e=>setNewGame(s=>({...s,slug:e.target.value}))} placeholder="e.g. day1-trivia"/></label>
          <label>Title<input required value={newGame.title} onChange={e=>setNewGame(s=>({...s,title:e.target.value}))} placeholder="Day 1 Trivia"/></label>
          <label>Category<input value={newGame.category} onChange={e=>setNewGame(s=>({...s,category:e.target.value}))}/></label>
          <label>Day (1-7)<input type="number" min="1" max="7" value={newGame.day_number} onChange={e=>setNewGame(s=>({...s,day_number:e.target.value}))}/></label>
          <label>Max points<input type="number" min="1" max="100" value={newGame.max_points} onChange={e=>setNewGame(s=>({...s,max_points:e.target.value}))}/></label>
          <label>Status<select value={newGame.status} onChange={e=>setNewGame(s=>({...s,status:e.target.value}))}><option value="draft">draft</option><option value="published">published</option><option value="closed">closed</option></select></label>
          <button className="button button-red" type="submit">SAVE GAME</button>
        </form>
        <div className="mini-list">{gamesList.map(g => <div key={g.id} className="mini-list-item"><span>{g.title}</span><span className="muted">Day {g.day_number} · {g.status} · {g.max_points}pts</span></div>)}{gamesList.length===0 && <p className="muted">No games yet.</p>}</div>
      </section>

      <section className="admin-section">
        <h2>Enter / update score</h2>
        <form className="admin-form" onSubmit={submitScore}>
          <label>Player<select required value={scoreForm.player_id} onChange={e=>setScoreForm(s=>({...s,player_id:e.target.value}))}>
            <option value="">Select player</option>
            {players.filter(p=>p.role!=="admin").map(p => <option key={p.id} value={p.id}>@{p.username} ({p.full_name || p.display_name})</option>)}
          </select></label>
          <label>Game<select required value={scoreForm.game_id} onChange={e=>setScoreForm(s=>({...s,game_id:e.target.value}))}>
            <option value="">Select game</option>
            {gamesList.map(g => <option key={g.id} value={g.id}>{g.title} (Day {g.day_number})</option>)}
          </select></label>
          <label>Points (0-100)<input type="number" min="0" max="100" required value={scoreForm.points} onChange={e=>setScoreForm(s=>({...s,points:e.target.value}))}/></label>
          <label>Placement (optional)<input type="number" min="1" value={scoreForm.placement} onChange={e=>setScoreForm(s=>({...s,placement:e.target.value}))}/></label>
          <label>Notes (optional)<input value={scoreForm.notes} onChange={e=>setScoreForm(s=>({...s,notes:e.target.value}))}/></label>
          <button className="button button-red" type="submit">SAVE SCORE</button>
        </form>
        <p className="muted" style={{marginTop:12}}>Saving the same player+game updates the existing score (upsert).</p>
      </section>
    </div>
  </main></Shell>;
}

function NotFound() { return <Shell><main className="login-page"><h1>404<br/><em>OUT OF BOUNDS.</em></h1><Link className="button button-red" to="/">RETURN HOME</Link></main></Shell>; }

export default function App() {
  return <Routes>
    <Route path="/" element={<Home/>}/>
    <Route path="/register" element={<Register/>}/>
    <Route path="/login" element={<Login/>}/>
    <Route path="/dashboard" element={<Dashboard/>}/>
    <Route path="/admin" element={<Admin/>}/>
    <Route path="*" element={<NotFound/>}/>
  </Routes>;
}
