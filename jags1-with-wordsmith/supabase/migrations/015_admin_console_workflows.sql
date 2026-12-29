-- Admin console support: challenge visibility, submission reviews, score audit,
-- and the least-privilege grants required by the existing RLS model.

alter table public.submissions
  add column if not exists reviewed_by uuid references public.profiles(id) on delete set null,
  add column if not exists reviewed_at timestamptz,
  add column if not exists feedback text;

create table if not exists public.score_audit_logs (
  id uuid primary key default gen_random_uuid(),
  player_id uuid references public.profiles(id) on delete set null,
  game_id uuid references public.games(id) on delete set null,
  previous_points integer,
  new_points integer,
  changed_by uuid references public.profiles(id) on delete set null,
  reason text not null check (char_length(reason) between 3 and 500),
  created_at timestamptz not null default now()
);

create index if not exists score_audit_logs_player_created_idx
  on public.score_audit_logs (player_id, created_at desc);
create index if not exists score_audit_logs_game_created_idx
  on public.score_audit_logs (game_id, created_at desc);

alter table public.score_audit_logs enable row level security;
revoke all on public.score_audit_logs from public, anon, authenticated;
grant select on public.score_audit_logs to authenticated;
drop policy if exists "Admins read score audit logs" on public.score_audit_logs;
create policy "Admins read score audit logs"
  on public.score_audit_logs for select to authenticated
  using (public.current_user_is_admin());

grant select, insert, update on public.games to authenticated;
grant select, update on public.submissions to authenticated;
grant select on public.announcements to anon, authenticated;
grant insert, update, delete on public.announcements to authenticated;

-- Keep the 24-player ceiling safe even if two invitations are provisioned at once.
create or replace function public.enforce_season01_player_cap()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.role = 'player' then
    lock table public.profiles in exclusive mode;
    if (select count(*) from public.profiles where role = 'player') >= 24 then
      raise exception 'The Season 01 roster is full (24 players).';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists enforce_season01_player_cap on public.profiles;
create trigger enforce_season01_player_cap
  before insert on public.profiles
  for each row execute function public.enforce_season01_player_cap();

drop policy if exists "Public read published announcements" on public.announcements;
create policy "Public read published announcements"
  on public.announcements for select to anon
  using (published = true);

drop policy if exists "Admins read all games" on public.games;
create policy "Admins read all games"
  on public.games for select to authenticated
  using (public.current_user_is_admin());

drop policy if exists "Admins update submissions" on public.submissions;
create policy "Admins update submissions"
  on public.submissions for update to authenticated
  using (public.current_user_is_admin())
  with check (public.current_user_is_admin());

create or replace function public.admin_review_submission(
  p_submission_id uuid,
  p_status public.submission_status,
  p_points integer default null,
  p_feedback text default '',
  p_reason text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_submission public.submissions%rowtype;
  v_game public.games%rowtype;
  v_previous_points integer;
  v_has_score boolean;
  v_reason text := left(btrim(coalesce(p_reason, '')), 500);
begin
  if not public.current_user_is_admin() then
    raise exception 'Administrator access required.';
  end if;
  if p_status not in ('submitted', 'under_review', 'verified', 'rejected') then
    raise exception 'Invalid submission status.';
  end if;

  select * into v_submission
  from public.submissions
  where id = p_submission_id
  for update;
  if not found then raise exception 'Submission not found.'; end if;

  select * into v_game from public.games where id = v_submission.game_id;
  if not found then raise exception 'Challenge not found.'; end if;

  select points into v_previous_points
  from public.scores
  where game_id = v_submission.game_id and player_id = v_submission.player_id
  for update;
  v_has_score := found;

  if p_status = 'verified' then
    if p_points is null or p_points < 0 or p_points > v_game.max_points then
      raise exception 'Points must be between 0 and the challenge maximum (%).', v_game.max_points;
    end if;
    if char_length(v_reason) < 3 then
      raise exception 'Enter a reason for awarding or changing points.';
    end if;

    insert into public.scores (game_id, player_id, points, verified_by, verified_at, notes)
    values (v_submission.game_id, v_submission.player_id, p_points, auth.uid(), now(), v_reason)
    on conflict (game_id, player_id) do update
      set points = excluded.points,
          verified_by = excluded.verified_by,
          verified_at = excluded.verified_at,
          notes = excluded.notes;

    if not v_has_score or v_previous_points is distinct from p_points then
      insert into public.score_audit_logs
        (player_id, game_id, previous_points, new_points, changed_by, reason)
      values
        (v_submission.player_id, v_submission.game_id,
         case when v_has_score then v_previous_points else null end,
         p_points, auth.uid(), v_reason);
    end if;
  else
    if v_has_score then
      if char_length(v_reason) < 3 then
        raise exception 'Enter a reason for removing the verified score.';
      end if;
      delete from public.scores
      where game_id = v_submission.game_id and player_id = v_submission.player_id;
      insert into public.score_audit_logs
        (player_id, game_id, previous_points, new_points, changed_by, reason)
      values
        (v_submission.player_id, v_submission.game_id, v_previous_points, null, auth.uid(), v_reason);
    end if;
  end if;

  update public.submissions
  set status = p_status,
      reviewed_by = auth.uid(),
      reviewed_at = now(),
      feedback = nullif(left(btrim(coalesce(p_feedback, '')), 2000), '')
  where id = p_submission_id;

  return jsonb_build_object(
    'success', true,
    'submission_id', p_submission_id,
    'status', p_status,
    'points', case when p_status = 'verified' then p_points else null end
  );
end;
$$;

create or replace function public.admin_set_score(
  p_player_id uuid,
  p_game_id uuid,
  p_points integer,
  p_reason text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_game public.games%rowtype;
  v_previous_points integer;
  v_has_score boolean;
  v_reason text := left(btrim(coalesce(p_reason, '')), 500);
begin
  if not public.current_user_is_admin() then
    raise exception 'Administrator access required.';
  end if;
  if not exists (select 1 from public.profiles where id = p_player_id and role = 'player') then
    raise exception 'Player not found.';
  end if;
  select * into v_game from public.games where id = p_game_id;
  if not found then raise exception 'Challenge not found.'; end if;
  if p_points is null or p_points < 0 or p_points > v_game.max_points then
    raise exception 'Points must be between 0 and the challenge maximum (%).', v_game.max_points;
  end if;
  if char_length(v_reason) < 3 then
    raise exception 'Enter a reason for this score adjustment.';
  end if;

  select points into v_previous_points
  from public.scores
  where game_id = p_game_id and player_id = p_player_id
  for update;
  v_has_score := found;

  insert into public.scores (game_id, player_id, points, verified_by, verified_at, notes)
  values (p_game_id, p_player_id, p_points, auth.uid(), now(), v_reason)
  on conflict (game_id, player_id) do update
    set points = excluded.points,
        verified_by = excluded.verified_by,
        verified_at = excluded.verified_at,
        notes = excluded.notes;

  if not v_has_score or v_previous_points is distinct from p_points then
    insert into public.score_audit_logs
      (player_id, game_id, previous_points, new_points, changed_by, reason)
    values
      (p_player_id, p_game_id,
       case when v_has_score then v_previous_points else null end,
       p_points, auth.uid(), v_reason);
  end if;

  return jsonb_build_object('success', true, 'points', p_points);
end;
$$;

revoke all on function public.admin_review_submission(uuid, public.submission_status, integer, text, text) from public, anon;
grant execute on function public.admin_review_submission(uuid, public.submission_status, integer, text, text) to authenticated;
revoke all on function public.admin_set_score(uuid, uuid, integer, text) from public, anon;
grant execute on function public.admin_set_score(uuid, uuid, integer, text) to authenticated;
