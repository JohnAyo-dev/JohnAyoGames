-- Additive launch gate: a benchmark set cannot launch until each stage has a
-- current, administrator-approved review tied to the exact benchmark values.
begin;

create table public.reflex_calibration_reviews (
  id bigint generated always as identity primary key,
  set_id uuid not null references public.reflex_benchmark_sets(id) on delete restrict,
  stage smallint not null check (stage between 1 and 6),
  benchmark_hash text not null check (benchmark_hash ~ '^[0-9a-f]{64}$'),
  evidence_sha256 text not null check (evidence_sha256 ~ '^[0-9a-f]{64}$'),
  evidence_reference text not null check (char_length(btrim(evidence_reference)) between 1 and 1000),
  sample_size integer not null check (sample_size > 0),
  device_strata jsonb not null check (jsonb_typeof(device_strata) = 'array' and jsonb_array_length(device_strata) > 0),
  review_notes text not null check (char_length(btrim(review_notes)) between 3 and 2000),
  approved boolean not null,
  reviewed_by uuid not null references public.profiles(id) on delete restrict,
  reviewed_at timestamptz not null default clock_timestamp()
);

alter table public.reflex_calibration_reviews enable row level security;
revoke all on public.reflex_calibration_reviews from public, anon, authenticated;
grant all on public.reflex_calibration_reviews to service_role;
revoke all on sequence public.reflex_calibration_reviews_id_seq from public, anon, authenticated;
grant all on sequence public.reflex_calibration_reviews_id_seq to service_role;

create or replace function public._reflex_calibration_review_append_only()
returns trigger language plpgsql set search_path = public as $$
begin
  raise exception 'REFLEX calibration reviews are append-only.';
end;
$$;
create trigger reflex_calibration_review_append_only
before update or delete on public.reflex_calibration_reviews
for each row execute function public._reflex_calibration_review_append_only();

create or replace function public.reflex_admin_record_calibration_review(
  p_set_id uuid,
  p_stage integer,
  p_evidence_sha256 text,
  p_evidence_reference text,
  p_sample_size integer,
  p_device_strata jsonb,
  p_review_notes text,
  p_approved boolean
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := public._reflex_require_admin();
  v_b public.reflex_benchmarks%rowtype;
  v_hash text;
  v_id bigint;
begin
  if p_stage not between 1 and 6 then raise exception 'Invalid REFLEX stage.'; end if;
  if p_evidence_sha256 !~ '^[0-9a-fA-F]{64}$' then raise exception 'Evidence SHA-256 must contain 64 hexadecimal characters.'; end if;
  if char_length(btrim(coalesce(p_evidence_reference,''))) not between 1 and 1000 then raise exception 'Evidence reference is required.'; end if;
  if coalesce(p_sample_size,0) < 1 then raise exception 'Calibration sample size must be positive.'; end if;
  if jsonb_typeof(p_device_strata) <> 'array' or jsonb_array_length(p_device_strata) = 0 then raise exception 'Device and network strata are required.'; end if;
  if char_length(btrim(coalesce(p_review_notes,''))) not between 3 and 2000 then raise exception 'Review notes must contain 3-2000 characters.'; end if;

  select * into v_b from public.reflex_benchmarks b where b.set_id=p_set_id and b.stage=p_stage;
  if not found or v_b.gold_ms <= 0 or v_b.cutoff_ms <= v_b.gold_ms then raise exception 'A valid benchmark row is required before review.'; end if;
  v_hash := encode(digest(convert_to(concat_ws('|',p_set_id::text,p_stage::text,v_b.gold_ms::text,v_b.cutoff_ms::text,v_b.calibration_meta::text),'UTF8'),'sha256'),'hex');

  insert into public.reflex_calibration_reviews(set_id,stage,benchmark_hash,evidence_sha256,evidence_reference,sample_size,device_strata,review_notes,approved,reviewed_by)
  values(p_set_id,p_stage,v_hash,lower(p_evidence_sha256),btrim(p_evidence_reference),p_sample_size,p_device_strata,btrim(p_review_notes),p_approved,v_uid)
  returning id into v_id;
  perform public._reflex_audit(null,null,null,'calibration_review_recorded',jsonb_build_object('review_id',v_id,'set_id',p_set_id,'stage',p_stage,'sample_size',p_sample_size,'approved',p_approved,'evidence_sha256',lower(p_evidence_sha256),'benchmark_hash',v_hash));
  return jsonb_build_object('ok',true,'review_id',v_id,'benchmark_hash',v_hash,'approved',p_approved);
end;
$$;

create or replace function public.reflex_admin_get_calibration_reviews(p_set_id uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := public._reflex_require_admin(); v_rows jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object(
    'stage',x.stage,'approved',x.approved,'sample_size',x.sample_size,'device_strata',x.device_strata,
    'evidence_sha256',x.evidence_sha256,'evidence_reference',x.evidence_reference,'review_notes',x.review_notes,
    'reviewed_by',x.reviewed_by,'reviewed_at',x.reviewed_at,'current_benchmark',
      x.benchmark_hash=encode(digest(convert_to(concat_ws('|',b.set_id::text,b.stage::text,b.gold_ms::text,b.cutoff_ms::text,b.calibration_meta::text),'UTF8'),'sha256'),'hex')
  ) order by x.stage),'[]'::jsonb)
  into v_rows
  from (select distinct on (r.stage) r.* from public.reflex_calibration_reviews r where r.set_id=p_set_id order by r.stage,r.reviewed_at desc,r.id desc) x
  join public.reflex_benchmarks b on b.set_id=x.set_id and b.stage=x.stage;
  return v_rows;
end;
$$;

create or replace function public.reflex_admin_launch()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := public._reflex_require_admin();
  v_comp public.reflex_competition%rowtype;
  v_count integer;
begin
  select * into v_comp from public.reflex_competition c where c.id=1 for update;
  if v_comp.launched_at is not null then return jsonb_build_object('ok',true,'already_launched',true,'launched_at',v_comp.launched_at); end if;
  if v_comp.benchmark_set_id is null then raise exception 'Select a calibrated benchmark set before launching.'; end if;
  select count(*) into v_count from public.reflex_benchmarks b
  where b.set_id=v_comp.benchmark_set_id and b.gold_ms>0 and b.cutoff_ms>b.gold_ms;
  if v_count<>6 then raise exception 'All six stage benchmarks must be set before launch lock.'; end if;

  with latest as (
    select distinct on (r.stage) r.stage,r.approved,r.benchmark_hash
    from public.reflex_calibration_reviews r where r.set_id=v_comp.benchmark_set_id
    order by r.stage,r.reviewed_at desc,r.id desc
  ), current_benchmarks as (
    select b.stage,encode(digest(convert_to(concat_ws('|',b.set_id::text,b.stage::text,b.gold_ms::text,b.cutoff_ms::text,b.calibration_meta::text),'UTF8'),'sha256'),'hex') as benchmark_hash
    from public.reflex_benchmarks b where b.set_id=v_comp.benchmark_set_id and b.gold_ms>0 and b.cutoff_ms>b.gold_ms
  )
  select count(*) into v_count from current_benchmarks b join latest r using(stage)
  where r.approved and r.benchmark_hash=b.benchmark_hash;
  if v_count<>6 then raise exception 'All six current benchmarks require an approved calibration evidence review before launch.'; end if;

  update public.reflex_competition set launched_at=clock_timestamp() where id=1 returning * into v_comp;
  perform public._reflex_audit(v_comp.game_id,null,null,'competition_launched',jsonb_build_object('benchmark_set_id',v_comp.benchmark_set_id,'calibration_reviews_required',6));
  return jsonb_build_object('ok',true,'already_launched',false,'launched_at',v_comp.launched_at);
end;
$$;

revoke all on function public._reflex_calibration_review_append_only() from public,anon,authenticated;
revoke all on function public.reflex_admin_record_calibration_review(uuid,integer,text,text,integer,jsonb,text,boolean),public.reflex_admin_get_calibration_reviews(uuid),public.reflex_admin_launch() from public,anon;
grant execute on function public.reflex_admin_record_calibration_review(uuid,integer,text,text,integer,jsonb,text,boolean),public.reflex_admin_get_calibration_reviews(uuid),public.reflex_admin_launch() to authenticated;

commit;
