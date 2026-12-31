-- Run after migrations 001-023 in a disposable Supabase/Postgres database.
do $$
begin
  if not (select relrowsecurity from pg_class where oid='public.reflex_calibration_reviews'::regclass) then
    raise exception 'calibration review RLS is missing';
  end if;
  if has_table_privilege('anon','public.reflex_calibration_reviews','select') or
     has_table_privilege('authenticated','public.reflex_calibration_reviews','select') then
    raise exception 'browser roles can read private calibration review evidence';
  end if;
  if has_sequence_privilege('anon','public.reflex_calibration_reviews_id_seq','usage') or
     has_sequence_privilege('authenticated','public.reflex_calibration_reviews_id_seq','usage') then
    raise exception 'browser roles can advance the private calibration review sequence';
  end if;
  if has_function_privilege('anon','public.reflex_admin_record_calibration_review(uuid,integer,text,text,integer,jsonb,text,boolean)','execute') then
    raise exception 'anon can record calibration approval';
  end if;
  if has_function_privilege('anon','public.reflex_admin_get_calibration_reviews(uuid)','execute') then
    raise exception 'anon can inspect calibration evidence';
  end if;
  if has_function_privilege('anon','public.reflex_admin_launch()','execute') then
    raise exception 'anon can launch REFLEX';
  end if;
  if not has_function_privilege('authenticated','public.reflex_admin_record_calibration_review(uuid,integer,text,text,integer,jsonb,text,boolean)','execute') then
    raise exception 'authenticated admin RPC grant is missing';
  end if;
  if not has_function_privilege('authenticated','public.reflex_admin_launch()','execute') then
    raise exception 'authenticated launch RPC grant is missing';
  end if;
  if not exists(select 1 from pg_trigger where tgrelid='public.reflex_calibration_reviews'::regclass and tgname='reflex_calibration_review_append_only' and not tgisinternal) then
    raise exception 'append-only calibration audit trigger is missing';
  end if;
end;
$$;
