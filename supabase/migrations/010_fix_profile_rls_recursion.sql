-- Fix infinite recursion in admin profile RLS policies.
-- The policies previously selected from public.profiles inside a policy on
-- public.profiles, so any admin profile read hit recursive RLS evaluation.
-- A SECURITY DEFINER helper reads the caller's role once, bypassing RLS safely.

create or replace function public.current_user_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'::public.player_role
      and status = 'active'
  );
$$;

revoke all on function public.current_user_is_admin() from public, anon;
grant execute on function public.current_user_is_admin() to authenticated, service_role;

drop policy if exists "Admins read all profiles" on public.profiles;
create policy "Admins read all profiles"
  on public.profiles for select
  to authenticated
  using (public.current_user_is_admin());

drop policy if exists "Admins update profiles" on public.profiles;
create policy "Admins update profiles"
  on public.profiles for update
  to authenticated
  using (public.current_user_is_admin())
  with check (public.current_user_is_admin() and role in ('player', 'admin'));
