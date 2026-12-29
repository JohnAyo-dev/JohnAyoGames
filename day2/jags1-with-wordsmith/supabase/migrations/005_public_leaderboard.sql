-- Public leaderboard exposes only player identity and competition totals.
-- Rank is calculated in PostgreSQL so tied scores share the same position.
create or replace view public.leaderboard as
select
  standings.player_id,
  standings.username,
  standings.display_name,
  standings.avatar_path,
  standings.total_points,
  standings.games_scored,
  standings.first_place_finishes,
  rank() over (order by standings.total_points desc)::integer as rank
from (
  select
    p.id as player_id,
    p.username,
    p.display_name,
    p.avatar_path,
    coalesce(sum(s.points), 0)::integer as total_points,
    count(s.id)::integer as games_scored,
    count(*) filter (where s.placement = 1)::integer as first_place_finishes
  from public.profiles p
  left join public.scores s on s.player_id = p.id
  where p.role = 'player' and p.is_active = true
  group by p.id, p.username, p.display_name, p.avatar_path
) as standings;

grant select on public.leaderboard to anon, authenticated;

comment on view public.leaderboard is
  'Public-safe active player standings. Private profile fields are excluded.';
