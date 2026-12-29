-- Keep generated Season 01 IDs above every existing profile ID.
-- Some profiles were assigned IDs before the sequence trigger was installed.
select setval(
  'public.jag_player_id_seq',
  greatest(
    coalesce((
      select max(substring(player_id from 5)::integer) + 1
      from public.profiles
      where role = 'player'
        and player_id ~ '^JAG-[0-9]{4}$'
    ), 1),
    (select last_value + case when is_called then 1 else 0 end from public.jag_player_id_seq)
  ),
  false
);
