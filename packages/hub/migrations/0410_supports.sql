-- One index of what every claim in the hub rests on (VAN-3221, ORC-0065):
-- one row for each reason, whoever holds it. The text of a document, the
-- fields of a record, the events of an item, and the row of a conflict
-- stay the truth; each write puts its own lines here again.
--
--   holder    what the line is written in, and the write that owns it
--   claim     what it holds up, by id: a part of a document, a claim in
--             one, a record, an item, or conflict:<n>
--   place     where in its holder: a box, view#heading, claims.<id>, the
--             words of a done line; empty for the holder itself
--   slot      what kind of line it was before it was one: evidence, claim,
--             rests_on, inherits, said, pin, tick, passage, proposal
--   source    what it rests on, by id for a thing of the hub: it moves and
--             its line still finds it
--   v         the source as it was when the line was last judged: a box's
--             hash, an item's body, a record's substance, an edition, a
--             commit, or the hash of a part's words. Whether it moved is
--             read, never kept.
--
-- web_sources says of each web page a line rests on whether it still says
-- the quote. It holds the quote and never the page.
-- locks: orgs, documents, things, decisions
create table supports (
  org_id text not null references orgs(id) on delete cascade,
  holder_kind text not null check (holder_kind in ('document', 'record', 'item', 'conflict')),
  holder_id text not null,
  claim text not null,
  place text not null default '',
  slot text not null,
  n int not null,
  about text not null default '',
  kind text,
  leaf text,
  source_kind text check (source_kind in ('record', 'item', 'thing', 'standard', 'web', 'entity', 'code')),
  source text,
  part text,
  written_as text,
  quote text,
  says text,
  by_who text,
  field text,
  read_on date,
  files text[],
  v text,
  primary key (holder_id, slot, place, n)
);
create index supports_claim on supports (claim);
create index supports_source on supports (source) where source is not null;
create index supports_says on supports using gin (to_tsvector('english', about)) where slot = 'claim' and n = 0;

create table web_sources (
  org_id text not null references orgs(id) on delete cascade,
  url text not null,
  -- The words a line quotes, or empty for a line that only points at the page.
  quote text not null default '',
  holds boolean not null default true,
  etag text,
  modified text,
  read_at timestamptz not null default now(),
  primary key (org_id, url, quote)
);
create index web_sources_read on web_sources (org_id, read_at);

alter table decisions add column rests_on jsonb not null default '[]'::jsonb;

-- A claim a document holds is a thing of its own, as a box is.
alter table things drop constraint things_kind_check;
alter table things add constraint things_kind_check check (kind in ('workspace', 'document', 'page', 'section', 'view', 'box', 'claim', 'record', 'item', 'comment', 'bundle'));

-- What a thing rested on goes with it.
create or replace function things_gone(root text) returns void language sql as $$
  with recursive down(id) as (
    select root
    union
    select t.id from things t join down on t.home_id = down.id
  )
  update things set deleted_at = now() where id in (select id from down) and deleted_at is null;
  delete from supports where holder_id in (select id from things where id = root or home_id = root);
$$;

-- What an approval pinned.
insert into supports (org_id, holder_kind, holder_id, claim, slot, n, kind, source_kind, source, v)
  select i.org_id, 'item', i.id, i.id, 'pin', row_number() over (partition by i.id order by f.k, f.id) - 1, 'inference', f.k, f.id, f.v
    from item_rows i cross join lateral (
      select 'item' as k, x.id, x.v from jsonb_to_recordset(i.footing -> 'items') x(id text, v text)
      union all select 'record', x.id, x.v from jsonb_to_recordset(i.footing -> 'records') x(id text, v text)
      union all select 'thing', x.id, x.v from jsonb_to_recordset(i.footing -> 'boxes') x(id text, v text)
      union all select 'standard', i.footing #>> '{standard,scope}', i.footing #>> '{standard,v}' where jsonb_typeof(i.footing -> 'standard') = 'object') f
   where i.footing is not null;

-- What met each done line.
insert into supports (org_id, holder_kind, holder_id, claim, slot, n, about, kind, source_kind, source, says, v)
  select i.org_id, 'item', i.id, i.id, 'tick', t.n - 1, t.tick ->> 'text',
         case when e ? 'commit' then 'proof' when e ? 'check' then 'test' else 'observation' end,
         case when e ? 'commit' then 'code' end, e ->> 'commit', coalesce(e ->> 'check', e ->> 'note', e ->> 'name'), null
    from item_rows i cross join lateral jsonb_array_elements(i.ticks) with ordinality t(tick, n) cross join lateral (select t.tick -> 'evidence' as e) x;

-- The lines a record inherits, and the words each side of a clash says.
insert into supports (org_id, holder_kind, holder_id, claim, slot, n, about, kind, source_kind, source, written_as, says, v)
  select d.org_id, 'record', d.id, d.id, 'inherits', t.n - 1, d.title, 'inference', 'record', t.x ->> 'line', (t.x ->> 'scope') || '@' || (t.x ->> 'version'), t.x ->> 'stance', o.substance
    from decisions d cross join lateral jsonb_array_elements(d.inherits) with ordinality t(x, n) left join decisions o on o.id = t.x ->> 'line' where t.x ->> 'stance' <> 'departs';
insert into supports (org_id, holder_kind, holder_id, claim, slot, n, about, leaf)
  select d.org_id, 'record', d.id, d.id, 'said', 0, d.title, 'observation' from decisions d where jsonb_array_length(d.said) > 0;
insert into supports (org_id, holder_kind, holder_id, claim, slot, n, about, kind, source_kind, source, quote)
  select c.org_id, 'conflict', 'conflict:' || c.org_id || ':' || c.number, 'conflict:' || c.number, 'passage', t.n - 1, c.why, 'quote', 'record', t.x ->> 'record', t.x ->> 'quote'
    from standard_conflicts c cross join lateral jsonb_array_elements(coalesce(c.passages, '[]'::jsonb)) with ordinality t(x, n);

-- A document with evidence is read again for the lines it holds; none has a claim yet.
update documents d set parts_version_id = null from versions v where v.id = d.head_version_id and v.yaml ~ '(^|\n)evidence:';
analyze supports;
