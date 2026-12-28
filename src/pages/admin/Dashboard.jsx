import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../../lib/supabase.js";
import { useAuth } from "../../contexts/AuthContext.jsx";

const PLAYER_FIELDS = "id,player_id,full_name,display_name,username,role,status,must_change_password,created_at";

export default function AdminDashboard() {
  const { profile, signOut } = useAuth();
  const navigate = useNavigate();

  const [players, setPlayers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [form, setForm] = useState({ full_name: "", username: "", password: "" });
  const [showPassword, setShowPassword] = useState(false);

  const loadPlayers = useCallback(async () => {
    setLoading(true);
    setError("");
    const { data, error: queryError } = await supabase
      .from("profiles")
      .select(PLAYER_FIELDS)
      .order("created_at", { ascending: true });
    if (queryError) setError(queryError.message);
    else setPlayers(data || []);
    setLoading(false);
  }, []);

  useEffect(() => { loadPlayers(); }, [loadPlayers]);

  async function callAdmin(body) {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("admin-players", { body });
      if (invokeError) {
        const responseError = invokeError?.context?.error;
        throw new Error(responseError?.error || invokeError.message || "Request failed.");
      }
      if (data?.error) throw new Error(data.error);
      return data;
    } finally {
      setBusy(false);
    }
  }

  async function createPlayer(e) {
    e.preventDefault();
    try {
      const result = await callAdmin({
        action: "create",
        full_name: form.full_name.trim(),
        username: form.username.trim(),
        password: form.password || undefined
      });
      setMessage(`${result.player.full_name} provisioned as ${result.player.player_id} (@${result.player.username}).`);
      setForm({ full_name: "", username: "", password: "" });
      await loadPlayers();
    } catch (err) {
      setError(err.message || "Could not create player.");
    }
  }

  async function setStatus(player, status) {
    try {
      await callAdmin({ action: "set_status", player_id: player.id, status });
      setMessage(`${player.username} is now ${status}.`);
      await loadPlayers();
    } catch (err) {
      setError(err.message || "Could not update status.");
    }
  }

  async function resetPassword(player) {
    try {
      await callAdmin({ action: "reset_password", player_id: player.id });
      setMessage(`Password reset for ${player.username}. They must set a new password on next login.`);
      await loadPlayers();
    } catch (err) {
      setError(err.message || "Could not reset password.");
    }
  }

  async function handleSignOut() {
    await signOut();
    navigate("/login", { replace: true });
  }

  return <main className="admin-page">
    <div className="section-kicker">ORGANISER / ADMIN</div>
    <div className="admin-header">
      <h1>SEASON 01 CONTROL</h1>
      <div style={{ display: "flex", gap: 10 }}>
        <button className="button button-ghost" onClick={loadPlayers} disabled={busy || loading}>{loading ? "LOADING..." : "REFRESH"}</button>
        <button className="button button-ghost" onClick={handleSignOut}>SIGN OUT</button>
      </div>
    </div>
    <div className="admin-identity"><span>ADMIN ID</span><strong>{profile?.player_id || "ADM-0001"}</strong><span>@{profile?.username}</span></div>
    {error && <div className="alert error" role="alert">{error}</div>}
    {message && <div className="alert success" role="status">{message}</div>}

    <div className="admin-grid">
      <section className="admin-section">
        <h2>Provision a player</h2>
        <form className="admin-form" onSubmit={createPlayer}>
          <label>FULL NAME<input required value={form.full_name} onChange={e => setForm(s => ({ ...s, full_name: e.target.value }))} placeholder="Player's full name" /></label>
          <label>USERNAME<input required pattern="[A-Za-z0-9_]{3,20}" value={form.username} onChange={e => setForm(s => ({ ...s, username: e.target.value }))} placeholder="3-20 letters, numbers or underscores" /></label>
          <label>INITIAL PASSWORD <span className="optional">OPTIONAL — GENERATED IF BLANK</span>
            <span className="password-wrap">
              <input
                type={showPassword ? "text" : "password"}
                minLength="8"
                value={form.password}
                onChange={e => setForm(s => ({ ...s, password: e.target.value }))}
                placeholder="Leave blank to generate"
              />
              <button className="password-toggle" type="button" onClick={() => setShowPassword(v => !v)}>{showPassword ? "HIDE" : "SHOW"}</button>
            </span>
          </label>
          <button className="button button-red" type="submit" disabled={busy}>{busy ? "PROVISIONING..." : "CREATE PLAYER"}</button>
        </form>
        <p className="muted" style={{ marginTop: 12 }}>Player IDs (JAG-0001, JAG-0002...) are generated by the database. Passwords are never shown or stored in plain text.</p>
      </section>

      <section className="admin-section">
        <h2>Accounts ({players.length})</h2>
        <div className="table-wrap">
          <table className="admin-table">
            <thead><tr><th>ID</th><th>Name</th><th>Username</th><th>Role</th><th>Status</th><th>Action</th></tr></thead>
            <tbody>
              {players.map(p => (
                <tr key={p.id}>
                  <td>{p.player_id || "-"}</td>
                  <td>{p.full_name || p.display_name}</td>
                  <td>@{p.username}</td>
                  <td>{p.role}</td>
                  <td>{p.status}</td>
                  <td>
                    {p.role !== "admin" && <div style={{ display: "flex", gap: 6 }}>
                      <button className="link-btn" disabled={busy} onClick={() => setStatus(p, p.status === "active" ? "suspended" : "active")}>{p.status === "active" ? "Suspend" : "Activate"}</button>
                      <button className="link-btn" disabled={busy} onClick={() => resetPassword(p)}>Reset password</button>
                    </div>}
                  </td>
                </tr>
              ))}
              {players.length === 0 && <tr><td colSpan="6" className="muted">No accounts yet.</td></tr>}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  </main>;
}
