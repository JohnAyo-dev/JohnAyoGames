import { MODE_NAMES } from "../logic/format.js";

export default function ModeTrack({ modes = [] }) {
  return (
    <ol className="ws-track" aria-label="Mode progress">
      {MODE_NAMES.map((name, i) => {
        const mode = modes.find((m) => m.mode === i + 1);
        const status = mode?.status || "locked";
        return (
          <li key={name} className={`is-${status}`} aria-current={status === "active" ? "step" : undefined}>
            <span>{String(i + 1).padStart(2, "0")}</span>
            <strong>{name}</strong>
            <em>{status === "finished" ? `${mode.points} pts` : status === "active" ? "NOW" : "LOCKED"}</em>
          </li>
        );
      })}
    </ol>
  );
}
