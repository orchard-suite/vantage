-- An item discarded by mistake (VAN-3109) is kept whole and left out of
-- every view. The table that holds every item is item_rows; items is the
-- view of the ones not discarded, so every read leaves a discarded item
-- out without a condition of its own. Only the store, which writes and
-- folds an item, and a lookup by key read item_rows. A new column goes on
-- item_rows, and the view is made again with it.
alter table items add column discarded jsonb;
alter table items rename to item_rows;
create view items as select * from item_rows where discarded is null;

-- The search feed names the table it fires on.
create or replace function index_feed_queue() returns trigger language plpgsql as $$
declare
  org text;
  kind text;
  id text;
  rec record;
begin
  if not exists (select 1 from index_push) then
    return null;
  end if;
  if tg_op = 'DELETE' then
    rec := old;
  else
    rec := new;
  end if;
  org := rec.org_id;
  if tg_table_name = 'documents' then
    kind := 'document';
    id := rec.id;
  elsif tg_table_name = 'decisions' then
    kind := 'record';
    id := rec.id;
  elsif tg_table_name = 'item_rows' then
    kind := 'item';
    id := rec.id;
  elsif tg_table_name = 'journal_days' then
    kind := 'journal';
    id := rec.workspace_id || '/' || rec.day;
  elsif tg_table_name = 'workspace_mirrors' then
    kind := 'workspace';
    id := rec.workspace_id;
  else
    kind := 'workspace';
    id := rec.id;
  end if;
  insert into index_feed (org_id, thing, thing_id) values (org, kind, id);
  insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key)
    values (md5(random()::text || clock_timestamp()::text), org, 'index', '{}'::jsonb, now() + interval '2 seconds', 3, 'index:' || org)
    on conflict (dedupe_key) where state = 'queued' do nothing;
  return null;
end;
$$;
