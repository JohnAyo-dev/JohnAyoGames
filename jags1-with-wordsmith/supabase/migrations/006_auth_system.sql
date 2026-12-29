-- JohnAyo Games Season 01 — Authentication system schema
-- Run after 001, 002, 003, 004, 005 in the Supabase SQL Editor.

create extension if not exists pgcrypto;

create sequence if not exists public.jag_player_id_seq start with 1 increment by 1;
create sequence if not exists public.jag_admin_id_seq start with 1 increment by 1;

alter table public.profiles
  add column if not exists player_id text,
  add column if not exists status text not null default 'active',
  add column if not exists must_change_password boolean not null default false,
  add column if not exists updated_at timestamptz not null default now();

alter table public.profiles
  drop constraint if exists profiles_player_id_key;
alter table public.profiles
  add constraint profiles_player_id_key unique (player_id);

alter table public.profiles
  drop constraint if exists profiles_player_id_format_check;
alter table public.profiles
  add constraint profiles_player_id_format_check
  check (player_id is null or player_id ~ '^(JAG|ADM)-[0-9]{4}$');

alter table public.profiles
  drop constraint if exists profiles_status_check;
alter table public.profiles
  add constraint profiles_status_check
  check (status in ('active', 'pending', 'suspended'));

create index if not exists profiles_status_idx on public.profiles (status);
create index if not exists profiles_role_idx on public.profiles (role);

create or replace function public.assign_player_id_and_touch()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.player_id is null then
    if new.role = 'admin' then
      new.player_id := 'ADM-' || lpad(nextval('public.jag_admin_id_seq')::text, 4, '0');
    else
      new.player_id := 'JAG-' || lpad(nextval('public.jag_player_id_seq')::text, 4, '0');
    end if;
  end if;

  new.is_active := (new.status = 'active');
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists assign_player_id_and_touch on public.profiles;
create trigger assign_player_id_and_touch
before insert on public.profiles
for each row execute function public.assign_player_id_and_touch();

create or replace function public.sync_profile_status_and_touch()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  new.is_active := (new.status = 'active');
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists sync_profile_status_and_touch on public.profiles;
create trigger sync_profile_status_and_touch
before update on public.profiles
for each row execute function public.sync_profile_status_and_touch();

create or replace function public.prevent_privileged_field_changes()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if current_user not in ('service_role', 'postgres') then
    if new.role is distinct from old.role
      or new.player_id is distinct from old.player_id
      or new.status is distinct from old.status
      or new.is_active is distinct from old.is_active
      or new.must_change_password is distinct from old.must_change_password then
      raise exception 'Privileged profile fields can only be changed by the organiser.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists prevent_role_change on public.profiles;
drop trigger if exists prevent_privileged_field_changes on public.profiles;
create trigger prevent_privileged_field_changes
before update on public.profiles
for each row execute function public.prevent_privileged_field_changes();

update public.profiles
set status = 'active'
where status is null;

do $$
declare
  v_row record;
begin
  for v_row in
    select id, role from public.profiles
    where player_id is null
    order by (role = 'admin') desc, created_at asc
  loop
    if v_row.role = 'admin' then
      update public.profiles
      set player_id = 'ADM-' || lpad(nextval('public.jag_admin_id_seq')::text, 4, '0')
      where id = v_row.id;
    else
      update public.profiles
      set player_id = 'JAG-' || lpad(nextval('public.jag_player_id_seq')::text, 4, '0')
      where id = v_row.id;
    end if;
  end loop;
end;
$$;

update public.profiles
set is_active = (status = 'active')
where is_active is distinct from (status = 'active');

drop policy if exists "Players update own profile" on public.profiles;
create policy "Players update own profile" on public.profiles
for update to authenticated
using (auth.uid() = id)
with check (
  auth.uid() = id
  and role = 'player'
  and status = 'active'
  and is_active = true
);

create or replace function public.clear_must_change_password()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'Not authenticated.';
  end if;

  update public.profiles
  set must_change_password = false
  where id = auth.uid();
end;
$$;

revoke all on function public.clear_must_change_password() from public, anon;
grant execute on function public.clear_must_change_password() to authenticated;
