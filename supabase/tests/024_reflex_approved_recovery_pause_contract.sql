-- Run after migrations 001-022 and timestamped migrations 20261231220659/20270101010653.
do $$
declare
  v_def text := pg_get_functiondef('public._reflex_apply_approved_recovery_pause()'::regprocedure);
begin
  if not exists (
    select 1 from pg_trigger
    where tgrelid='public.reflex_attempts'::regclass
      and tgname='reflex_attempt_active_time' and not tgisinternal
  ) then raise exception 'approved recovery pause trigger is missing'; end if;
  if has_function_privilege('anon','public._reflex_apply_approved_recovery_pause()','execute') or
     has_function_privilege('authenticated','public._reflex_apply_approved_recovery_pause()','execute') then
    raise exception 'browser role can call the private pause trigger function';
  end if;
  if position('new.stage between 2 and 6' in v_def)=0 then raise exception 'pause calculation is not isolated from Stage 01'; end if;
  if position('r.status = ''approved_resume''' in v_def)=0 then raise exception 'only approved resume recoveries should pause time'; end if;
  if position('new.raw_completion_ms := new.raw_completion_ms - v_pause_ms' in v_def)=0 then raise exception 'pause time is not removed from raw completion time'; end if;
  if position('public.reflex_score_for_time' in v_def)=0 then raise exception 'stage score is not recomputed from active time'; end if;
end;
$$;
