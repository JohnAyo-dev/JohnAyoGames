export default function ModeProgress({ modes = [] }) {
  return <div className="ws-progress">
    {modes.map(m => <div
      className={`ws-progress-step ${m.status === "finished" ? "ws-progress-done" : m.status === "active" ? "ws-progress-active" : ""}`}
      key={m.mode}
    >
      <span>{String(m.mode).padStart(2, "0")}</span>
      <strong>{m.name}</strong>
      <em>{m.status === "locked" ? "LOCKED" : `${m.points} PTS`}</em>
    </div>)}
  </div>;
}
