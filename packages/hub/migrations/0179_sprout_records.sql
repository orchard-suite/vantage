-- Sprout's conversations kept as records (VAN-5029). A conversation is kept
-- when the hub was in records mode as it began, and only a kept one is ever
-- open to a compliance reader, so a change of mode looks forward. A
-- person's delete of a kept conversation hides it at once; the hub removes
-- it once the organization's floor has passed and no hold covers it.
--
-- The table that holds every conversation is sprout_conversation_rows;
-- sprout_conversations is the view of the ones not hidden, so every read
-- leaves a hidden conversation out without a condition of its own. Only
-- the store's delete and sweep and the compliance reader read the rows. A
-- new column goes on sprout_conversation_rows, and the view is made again
-- with it.
alter table sprout_conversations add column kept boolean not null default false;
alter table sprout_conversations add column hidden_at timestamptz;
alter table sprout_conversations rename to sprout_conversation_rows;
create view sprout_conversations as select * from sprout_conversation_rows where hidden_at is null;
create index sprout_conversation_rows_kept on sprout_conversation_rows (org_id, updated_at) where kept;

-- A conversation is kept when its organization is in records mode as it begins.
create function sprout_conversation_kept() returns trigger language plpgsql as $$
begin
  new.kept := coalesce((select settings->'sprout'->'records'->>'mode' = 'records' from orgs where id = new.org_id), false);
  return new;
end;
$$;
create trigger sprout_conversation_kept before insert on sprout_conversation_rows for each row execute function sprout_conversation_kept();

-- Every look a compliance reader takes: a search, or a conversation read,
-- with who, when, and why. It names a conversation by id and outlives it.
create table sprout_record_looks (
  id text primary key,
  org_id text not null references orgs(id),
  reader_id text not null references users(id),
  conversation_id text,
  query text,
  why text not null,
  created_at timestamptz not null default now()
);
create index sprout_record_looks_by_org on sprout_record_looks (org_id, created_at desc);

analyze sprout_conversation_rows;
