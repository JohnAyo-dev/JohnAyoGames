-- Season 01 roster: usernames may contain dots and punctuation, and be 2-30 chars.
-- Player IDs are assigned to match the published roster numbers (01 -> JAG-0001, 00 -> ADM-0000).

alter table public.profiles
  drop constraint if exists profiles_username_check;
alter table public.profiles
  add constraint profiles_username_check
  check (username ~ '^[A-Za-z0-9_.?¿]{2,30}$');

alter table public.profiles
  drop constraint if exists profiles_username_lower_unique;
create unique index if not exists profiles_username_lower_unique
  on public.profiles (lower(username));
