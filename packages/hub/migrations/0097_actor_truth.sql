-- Who acted is what the credential proves (VAN-3102). Two new kinds:
-- token, a key with no agent behind it; import, what the import verb
-- writes. Every event keeps the key it came through.
alter table item_events drop constraint item_events_actor_kind_check;
alter table item_events add constraint item_events_actor_kind_check check (actor_kind in ('person', 'agent', 'token', 'import', 'app', 'system'));
alter table item_events add column token_id text;

-- The past is relabeled once, and only where an event's own fields prove
-- it; what an event set, its time, and its order never change. An
-- import's marks: a created event that carries `imported`; a note or a
-- tracked change that carries `said`, on an item the same actor imported;
-- the came-from link written in the same commit as the item; a file sent
-- with an import key. Then a person's write through the API or the CLI
-- with no agent and no client was a key's. One audit entry per
-- organization says how many of each.
with made as (
  select item_id, actor_id, at from item_events
   where type = 'created' and data ? 'imported' and actor_kind in ('person', 'agent')
), proven as (
  select distinct e.position from item_events e
    join made m on m.item_id = e.item_id and m.actor_id is not distinct from e.actor_id
   where e.actor_kind in ('person', 'agent') and (
     (e.type = 'created' and e.data ? 'imported')
     or (e.type in ('noted', 'tracked') and e.data ? 'said')
     or (e.type = 'linked' and e.data ->> 'rel' = 'came-from' and e.at = m.at)
     or (e.type = 'attached' and e.idempotency_key like 'import:%'))
), imported as (
  update item_events set actor_kind = 'import'
   where position in (select position from proven)
  returning org_id
), keyed as (
  update item_events set actor_kind = 'token'
   where actor_kind = 'person' and agent_id is null and surface in ('api', 'cli')
     and position not in (select position from proven)
  returning org_id
), counts as (
  select org_id, 'import' as kind, count(*) as n from imported group by org_id
  union all
  select org_id, 'token', count(*) from keyed group by org_id
)
insert into audit (id, org_id, who, what, surface, target, details)
select 'migration-0097-' || org_id, org_id, 'system', 'events.relabel', 'system', 'item_events',
       jsonb_object_agg(kind, n) || jsonb_build_object('decision', 'VAN-3102')
  from counts group by org_id;
