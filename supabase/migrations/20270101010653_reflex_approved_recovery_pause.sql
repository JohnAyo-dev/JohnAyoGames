-- Approved Stage 02-06 recovery pauses are excluded from official completion
-- time. Stage 01 is deliberately untouched.
begin;

create or replace function public._reflex_apply_approved_recovery_pause()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pause_ms bigint := 0;
begin
  if old.status = 'in_progress' and new.status = 'completed' and new.stage between 2 and 6 then
    if exists (
      select 1 from public.reflex_recovery_requests r
      where r.attempt_id = new.id and r.status = 'approved_resume'
        and (r.resolved_at is null or r.resolved_at < r.requested_at)
    ) then
      raise exception 'An approved recovery pause has invalid server timestamps.';
    end if;

    select coalesce(sum(floor(extract(epoch from (r.resolved_at - r.requested_at)) * 1000)::bigint), 0)
      into v_pause_ms
    from public.reflex_recovery_requests r
    where r.attempt_id = new.id and r.status = 'approved_resume';

    if v_pause_ms > new.raw_completion_ms then
      raise exception 'Approved recovery pause exceeds the recorded wall time.';
    end if;

    new.raw_completion_ms := new.raw_completion_ms - v_pause_ms;
    new.score := public.reflex_score_for_time(
      new.raw_completion_ms + (new.penalty_ms::bigint * new.mistake_count),
      new.gold_ms,
      new.cutoff_ms
    );
  end if;
  return new;
end;
$$;

drop trigger if exists reflex_attempt_active_time on public.reflex_attempts;
create trigger reflex_attempt_active_time
before update on public.reflex_attempts
for each row execute function public._reflex_apply_approved_recovery_pause();

revoke all on function public._reflex_apply_approved_recovery_pause() from public, anon, authenticated;

commit;
