import { Link } from "react-router-dom";

export default function WordsmithShell({ children, devMode = false }) {
  return (
    <div className="app-shell">
      <header className="topbar">
        <Link to="/" className="brand"><span className="brand-mark">JG</span><span>JOHNAYO <b>GAMES</b></span></Link>
        <nav aria-label="Game navigation">
          <Link to="/leaderboard" className="nav-login">LEADERBOARD</Link>
          <Link to="/player/dashboard" className="nav-cta">DASHBOARD</Link>
        </nav>
      </header>
      {devMode && <div className="ws-devbar" role="status">DEVELOPMENT MOCK. NOT THE LIVE DATABASE.</div>}
      <main className="ws-main">{children}</main>
      <footer><span>JOHNAYO GAMES <b>SEASON 01</b></span><span>ARENA 02 / THE WORD SMITH</span></footer>
    </div>
  );
}
