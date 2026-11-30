-- The state each person first held or claimed an item in (VAN-3071), so a
-- checker who takes an item at its review is not one who worked it.
alter table items add column if not exists worked_in jsonb not null default '{}'::jsonb;

-- Each item folds its holds and claims again: the state it stood in at
-- each person's first hold or claim, so the table matches its log.
update items i set worked_in = coalesce((
  select jsonb_object_agg(u.user_id, u.state) from (
    select distinct on (e.data ->> 'userId') e.data ->> 'userId' as user_id,
      coalesce(
        (select m.data ->> 'to' from item_events m where m.item_id = e.item_id and m.type = 'moved' and m.position < e.position order by m.position desc limit 1),
        (select c.data ->> 'state' from item_events c where c.item_id = e.item_id and c.type = 'created' limit 1)
      ) as state
    from item_events e
    where e.item_id = i.id and e.type in ('held', 'claimed') and e.data ->> 'userId' is not null
    order by e.data ->> 'userId', e.position
  ) u where u.state is not null), '{}'::jsonb);
