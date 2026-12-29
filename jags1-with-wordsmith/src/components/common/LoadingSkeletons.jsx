function Block({ className = "", style }) {
  return <span className={`skeleton-block ${className}`} style={style} aria-hidden="true" />;
}

export function AuthPageSkeleton() {
  return <main className="auth-loading" role="status" aria-label="Loading account">
    <span className="visually-hidden">Loading your account…</span>
    <div className="auth-loading-layout" aria-hidden="true">
      <section className="auth-loading-story">
        <Block className="auth-loading-kicker" />
        <Block className="auth-loading-title" />
        <Block className="auth-loading-line auth-loading-line-long" />
        <Block className="auth-loading-line" />
        <div className="auth-loading-pills"><Block /><Block /><Block /></div>
      </section>
      <section className="auth-loading-form">
        <Block className="auth-loading-kicker" />
        <Block className="auth-loading-form-title" />
        <Block className="auth-loading-label" />
        <Block className="auth-loading-input" />
        <Block className="auth-loading-label" />
        <Block className="auth-loading-input" />
        <Block className="auth-loading-label" />
        <Block className="auth-loading-input" />
        <Block className="auth-loading-button" />
      </section>
    </div>
  </main>;
}

export function LeaderboardSkeleton() {
  return <div className="leaderboard-skeleton" role="status" aria-label="Loading official standings">
    <span className="visually-hidden">Loading official standings…</span>
    <div className="leaderboard-skeleton-row leaderboard-skeleton-head" aria-hidden="true">
      <Block /><Block /><Block /><Block />
    </div>
    {Array.from({ length: 6 }, (_, index) => <div className="leaderboard-skeleton-row" key={index} aria-hidden="true">
      <Block className="leaderboard-skeleton-rank" />
      <Block className="leaderboard-skeleton-name" />
      <Block className="leaderboard-skeleton-points" />
      <Block className="leaderboard-skeleton-rounds" />
    </div>)}
  </div>;
}

export function AdminTableSkeleton() {
  return <div className="admin-table-skeleton" role="status" aria-label="Loading player accounts">
    <span className="visually-hidden">Loading player accounts…</span>
    {Array.from({ length: 5 }, (_, index) => <div className="admin-table-skeleton-row" key={index} aria-hidden="true">
      <Block className="admin-skeleton-short" /><Block /><Block /><Block className="admin-skeleton-short" />
    </div>)}
  </div>;
}
