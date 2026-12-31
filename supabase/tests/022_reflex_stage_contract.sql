-- Run after migrations 001-022 in a disposable Supabase/Postgres database:
-- psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f supabase/tests/022_reflex_stage_contract.sql
do $$
declare
  v_seed bytea:=decode(repeat('42',32),'hex');
  v_payload jsonb;
  v_item jsonb;
  v_round integer;
  v_size integer;
  v_target text;
  v_n integer;
  v_count integer;
  v_targets integer;
  v_decoys integer;
  v_group integer;
  v_course jsonb;
  v_lane integer;
  v_next integer;
  v_row jsonb;
begin
  if not (select relrowsecurity from pg_class where oid='public.reflex_stage_runtime'::regclass) then raise exception 'runtime table RLS missing'; end if;
  if not (select relrowsecurity from pg_class where oid='public.reflex_stage_events'::regclass) then raise exception 'event table RLS missing'; end if;
  if has_function_privilege('anon','public.reflex_stage_action(uuid,uuid,jsonb)','execute') then raise exception 'anon can execute stage action'; end if;
  if has_sequence_privilege('anon','public.reflex_stage_events_server_order_seq','usage') or has_sequence_privilege('authenticated','public.reflex_stage_events_server_order_seq','usage') then raise exception 'browser roles can advance the private event-order sequence'; end if;
  if has_function_privilege('anon','public.reflex_admin_get_stage_audit(uuid)','execute') then raise exception 'anon can execute admin stage audit'; end if;
  if has_function_privilege('authenticated','public._reflex_stage_s26_payload(bytea,integer)','execute') then raise exception 'authenticated can call private generator'; end if;
  if not has_function_privilege('authenticated','public.reflex_stage_action(uuid,uuid,jsonb)','execute') then raise exception 'authenticated cannot call stage action'; end if;
  if to_regclass('public.reflex_attempts_official_slot_uidx') is null then raise exception 'official slot unique index missing'; end if;

  v_payload:=public._reflex_stage_s26_payload(v_seed,2);
  if (select count(*) from jsonb_object_keys(v_payload))<>24 then raise exception 'Colour Rush round count mismatch'; end if;
  for v_round in 1..24 loop
    v_item:=v_payload->v_round::text;
    v_n:=case when v_round<=8 then 3 when v_round<=16 then 4 else 6 end;
    if jsonb_array_length(v_item->'choices')<>v_n then raise exception 'Colour Rush choice tier mismatch at round %',v_round; end if;
    if not (v_item->'choices' @> jsonb_build_array(jsonb_build_object('id',v_item->>'target','colour',v_item->>'target','label',initcap(v_item->>'target')))) then raise exception 'Colour Rush target missing'; end if;
  end loop;

  v_payload:=public._reflex_stage_s26_payload(v_seed,3);
  if (select count(*) from jsonb_object_keys(v_payload))<>30 then raise exception 'Rapid Fire round count mismatch'; end if;
  for v_group in 1..3 loop
    select count(*) filter(where (value->>'target')::boolean),count(*) filter(where not (value->>'target')::boolean)
      into v_targets,v_decoys from jsonb_each(v_payload) where (value->>'group')::integer=v_group;
    if v_targets<>5 or v_decoys<>5 then raise exception 'Rapid Fire group % does not have five targets and decoys',v_group; end if;
  end loop;

  v_payload:=public._reflex_stage_s26_payload(v_seed,4);
  if (select count(*) from jsonb_object_keys(v_payload))<>18 then raise exception 'Target Hunt board count mismatch'; end if;
  for v_round in 1..18 loop
    v_item:=v_payload->v_round::text;
    v_size:=case when v_round<=6 then 3 when v_round<=12 then 4 else 5 end;
    if (v_item->>'size')::integer<>v_size or jsonb_array_length(v_item->'cells')<>v_size*v_size then raise exception 'Target Hunt grid size mismatch'; end if;
    select count(*) into v_count from jsonb_array_elements(v_item->'cells') as cells(cell) where cell->>'label'=v_item->>'target_label';
    if v_count<>1 then raise exception 'Target Hunt board must have exactly one target'; end if;
  end loop;

  v_payload:=public._reflex_stage_s26_payload(v_seed,5);
  v_round:=0;
  foreach v_n in array array[3,4,4,5,5,6,6,7,7,8] loop
    v_round:=coalesce(v_round,0)+1;
    if ((v_payload->(v_round::text))->>'length')::integer<>v_n or jsonb_array_length(v_payload->(v_round::text)->'sequence')<>v_n then raise exception 'Flash Memory sequence length mismatch'; end if;
  end loop;

  v_payload:=public._reflex_stage_s26_payload(v_seed,6);
  if (select count(*) from jsonb_object_keys(v_payload))<>18 then raise exception 'Dodge course count mismatch'; end if;
  for v_round in 1..18 loop
    v_item:=v_payload->v_round::text;
    v_n:=case when v_round<=6 then 2 when v_round<=12 then 3 else 4 end;
    v_course:=public._reflex_dodge_course(v_seed,v_round,0,v_n);
    if jsonb_array_length(v_course->'rows')<>v_n then raise exception 'Dodge beat count mismatch'; end if;
    v_lane:=(v_course->>'start_lane')::integer;
    for v_row in select value from jsonb_array_elements(v_course->'rows') loop
      if jsonb_array_length(v_row->'blocked')<>2 then raise exception 'Dodge row must block exactly two lanes'; end if;
      v_next:=(v_row->>'safe_lane')::integer;
      if abs(v_next-v_lane)>1 or (v_row->'blocked') @> jsonb_build_array(v_next) then raise exception 'Dodge generator did not preserve a valid route'; end if;
      v_lane:=v_next;
    end loop;
  end loop;
end;
$$;

