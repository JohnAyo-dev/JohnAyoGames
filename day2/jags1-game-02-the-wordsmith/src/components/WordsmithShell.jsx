import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { GAME } from "../modes/modeConfig.js";
import { displayName } from "../utils/format.js";

export default function WordsmithShell({ children, onSignOut, profile }) {
  return <div className="app-shell">
    <header className="topbar">
      <Link to="/" className="brand"><span className="brand-mark">JG</span><span>JOHNAYO <b>GAMES</b></span></Link>
      <nav aria-label="Main navigation">
        <a href="/#format">FORMAT</a>
        <a href="/games.html">GAMES</a>
        <a href="/about.html">ABOUT</a>
        <Link to="/leaderboard" className="nav-login">LEADERBOARD</Link>
        {onSignOut
          ? <button type="button" onClick={onSignOut} className="nav-cta">SIGN OUT <ArrowRight size={14}/></button>
          : <Link to="/login" className="nav-cta">LOGIN <ArrowRight size={14}/></Link>}
      </nav>
    </header>
    <main>
      <section className="hero">
        <div className="hero-noise"></div>
        <div className="hero-copy">
          <div className="eyebrow"><span className="live-dot"></span> ARENA 02 / INDIVIDUAL</div>
          <h1>THE<br/><em>WORDSMITH.</em></h1>
          <p className="hero-sub">{GAME.tagline}</p>
          <p className="hero-body">Six word games in one continuous competition, each with its own timer and a single attempt. Build your internal score out of 1,050 and convert it into up to 80 verified tournament points.</p>
          <div className="hero-actions">
            <a className="button button-red" href="#build">ENTER THE ARENA</a>
            <a className="button button-ghost" href="/games.html">ALL SIX GAMES</a>
          </div>
          <div className="hero-meta"><span>INDIVIDUAL</span><span>ARENA 02 OF 06</span></div>
        </div>
        <div className="hero-side">
          <div className="season-stamp"><span>ARENA</span><strong>02</strong><span>WORDSMITH</span></div>
          <div className="vertical-label">THE ARENA IS OPEN</div>
        </div>
        <div className="hero-bottom"><span>02 / 06 - THE WORDSMITH</span><span><a href="/games.html">BACK TO GAMES</a></span></div>
      </section>
      <section className="stats-strip">
        <div><strong>06</strong><span>WORD MODES</span></div>
        <div><strong>30</strong><span>TASKS</span></div>
        <div><strong>1050</strong><span>INTERNAL MAX</span></div>
        <div><strong>80</strong><span>TOURNAMENT POINTS</span></div>
      </section>
      <section className="quiz-section" id="build">
        <div className="section-kicker">ARENA 02 / THE WORDSMITH</div>
        <div className="quiz-wrap">
          <div className="quiz-who">Signed in as <strong>{displayName(profile)}</strong>{profile?.username ? " (@" + profile.username + ")" : ""}</div>
          {children}
        </div>
      </section>
    </main>
    <footer><span>JOHNAYO GAMES <b>SEASON 01</b></span><span>DIFFERENT LOCATIONS. ONE LEADERBOARD.</span></footer>
  </div>;
}
