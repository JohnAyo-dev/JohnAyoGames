import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { supabase } from "../../lib/supabase.js";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { rosterFor } from "../../roster.js";
import { AdminTableSkeleton } from "../../components/common/LoadingSkeletons.jsx";

const PLAYER_FIELDS = "id,player_id,full_name,display_name,username,role,status,must_change_password,created_at";

export default function AdminDashboard() {
  const { profile, signOut } = useAuth();
  const navigate = useNavigate();

  const [players, setPlayers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [temporaryPassword, setTemporaryPassword] = useState("");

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
    setTemporaryPassword("");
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
      const result = await callAdmin({ action: "reset_password", player_id: player.id });
      setTemporaryPassword(result.temporary_password || "");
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
    <div className="admin-identity"><span>ADMIN ID</span><strong>{profile?.player_id || "ADM-0000"}</strong><span>@{profile?.username}</span></div>
    {error && <div className="alert error" role="alert">{error}</div>}
    {message && <div className="alert success" role="status">{message}</div>}
    {temporaryPassword && <div className="admin-temp-credential" role="status">
      <div><strong>ONE-TIME TEMPORARY PASSWORD</strong><span>{temporaryPassword}</span><small>Share it privately with the player. They must replace it at first sign-in.</small></div>
      <div className="admin-temp-actions">
        <button className="button button-ghost" type="button" onClick={async () => {
          try { await navigator.clipboard.writeText(temporaryPassword); setMessage("Temporary password copied. Share it privately with the player."); }
          catch { setError("Copy was blocked by the browser. Select the temporary password and copy it manually."); }
        }}>COPY</button>
        <button className="link-btn" type="button" onClick={() => setTemporaryPassword("")}>HIDE</button>
      </div>
    </div>}

    <div className="admin-grid">
      <section className="admin-section">
        <h2>Fixed Season 01 roster</h2>
        <p className="muted">Only the 16 published accounts (No. 00–15) can sign in. Self-registration and new account creation are disabled. You can suspend a seat or reset its password from the table.</p>
      </section>

      <section className="admin-section">
        <h2>Accounts ({players.length})</h2>
        <div className="table-wrap">
          {loading ? <AdminTableSkeleton /> : <table className="admin-table">
              <thead><tr><th>NO.</th><th>ID</th><th>Name</th><th>Username</th><th>Role</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {players.map(p => (
                  <tr key={p.id}>
                    <td>{rosterFor(p)?.number || "-"}</td>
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
                {players.length === 0 && <tr><td colSpan="7" className="muted">No accounts yet.</td></tr>}
              </tbody>
            </table>}
        </div>
      </section>
    </div>
  </main>;
}
