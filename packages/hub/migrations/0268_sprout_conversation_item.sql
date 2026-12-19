-- A conversation opened from an item keeps the item, and how it works it
-- (VAN-5085): `step` from a step's button, `start` from Start, none from a
-- card. Every read of a person's conversations about an item reads these,
-- never the text of the about line. A new column goes on the rows, and the
-- view is made again with it.
alter table sprout_conversation_rows add column item_id text, add column works text check (works in ('step', 'start'));
create or replace view sprout_conversations as select * from sprout_conversation_rows where hidden_at is null;

-- The conversations from before: the item their newest about line names, and how its first message started it.
update sprout_conversation_rows c set item_id = a.item_id, works = a.works
  from (
    select distinct on (e.conversation_id) e.conversation_id, i.id as item_id,
           case when e.body->'about'->>'works' is null then null
                when exists (select 1 from sprout_queue q where q.conversation_id = e.conversation_id and q.scheduled and q.text = 'Work this item to done.') then 'start'
                else 'step' end as works
      from sprout_events e
      join sprout_conversation_rows r on r.id = e.conversation_id
      join workspaces w on w.org_id = r.org_id
      join item_rows i on i.workspace_id = w.id and e.body->'about'->>'href' = '/w/' || w.slug || '/work/' || i.key
     where e.body->>'kind' = 'about'
     order by e.conversation_id, e.seq desc
  ) a
 where c.id = a.conversation_id;

create index sprout_conversation_rows_item on sprout_conversation_rows (item_id) where item_id is not null;
analyze sprout_conversation_rows;
