import { ArrowDown, ArrowUp } from "lucide-react";

export const RANK_HISTORY_KEY = "jags_leaderboard_prev_ranks";

export function readSavedRanks() {
  try {
    return JSON.parse(localStorage.getItem(RANK_HISTORY_KEY) || "{}") || {};
  } catch {
    return {};
  }
}

export default function RankChangeIndicator({ currentRank, previousRank }) {
  const prev = Number(previousRank);
  if (!prev || prev === currentRank) return null;
  const movedUp = currentRank < prev;
  return movedUp
    ? <span className="rank-change rank-up" title={`Up ${prev - currentRank}`} aria-label={`Moved up ${prev - currentRank} places`}><ArrowUp size={14} strokeWidth={3}/></span>
    : <span className="rank-change rank-down" title={`Down ${currentRank - prev}`} aria-label={`Moved down ${currentRank - prev} places`}><ArrowDown size={14} strokeWidth={3}/></span>;
}
