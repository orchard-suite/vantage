-- Journal days join the index feed (VAN-3084): a day's write queues it,
-- as every other indexed thing's save does.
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
  elsif tg_table_name = 'items' then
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

create trigger index_feed_journal after insert or update or delete on journal_days for each row execute function index_feed_queue();
