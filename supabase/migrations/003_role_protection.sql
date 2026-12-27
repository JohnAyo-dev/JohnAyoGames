-- 8) Prevent role changes through the client API (manual SQL by organiser only)
create or replace function public.prevent_role_self_assignment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if current_user <> 'service_role' and current_user <> 'postgres' and new.role is distinct from old.role then
    raise exception 'Role changes are not allowed via the API.';
  end if;
  return new;
end;
$$;

drop trigger if exists prevent_role_change on public.profiles;
create trigger prevent_role_change
before update on public.profiles
for each row execute function public.prevent_role_self_assignment();
