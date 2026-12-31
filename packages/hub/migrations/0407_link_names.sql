-- The link index holds every name a page writes (VANW-267, VAN-3045), so
-- a page, an item, a person, and a glossary term each list what names them:
--
--   source   a page of a document, a record, an item's body, and now a day
--            of a journal (`<workspace id>/<day>`), by the passage that names it
--   rel      page    a view of this document or, by its web address, of another
--            names   an item or a record, by its key; it waits with no target until one takes the key
--            person  a person, by address, page, or full name
--            term    a glossary term, marked up as [[term:...]]
--            word    a term's name, or an acronym, that the text uses with no markup
--
-- A term and a word have no target: which definition is nearest is the
-- reader's own (VAN-3099), so target_ref holds the word's key and it is
-- settled as it is read. link_words holds the names the saved text has been
-- read for; a new one queues a pass over it, once for a burst of them.
-- A view keeps its title, and a hash of its page's text, so a list says a
-- page's name and two pages that read the same are found.
-- locks: orgs, users, journal_days, item_keys, things, links, glossary_terms
alter table things add column title text;

alter table links drop constraint links_source_kind_check;
alter table links add constraint links_source_kind_check check (source_kind in ('document', 'record', 'item', 'day'));
alter table links drop constraint links_place_kind_check;
alter table links add constraint links_place_kind_check check (place_kind in ('box', 'page', 'view', 'related', 'body', 'passage'));
alter table links drop constraint links_rel_check;
alter table links add constraint links_rel_check check (rel in ('cites', 'box', 'link', 'figure', 'beside', 'embed', 'names', 'page', 'person', 'term', 'word'));
-- What a page embeds or names is in the page.
update links set place_kind = 'page' where rel in ('embed', 'names') and place_kind = 'view';

create table link_words (
  org_id text not null references orgs(id) on delete cascade,
  word text not null,
  -- The pass that reads the saved text for it.
  pass text not null,
  primary key (org_id, word)
);

-- Every name a text is read for: each term's names, and each person's full name.
create view link_names as
  select org_id, name as word from glossary_terms
  union select t.org_id, a from glossary_terms t cross join lateral unnest(t.aliases) a
  union select org_id, display_name from users where display_name like '% %' and disabled_at is null;

create function link_names_new(org text, names text[]) returns void language plpgsql as $$
begin
  if exists (select 1 from unnest(names) n where n is not null and not exists (select 1 from link_words w where w.org_id = org and w.word = n)) then
    insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key)
      values (md5(random()::text || clock_timestamp()::text || org), org, 'link-names', '{}', now() + interval '1 minute', 3, 'link-names:' || org) on conflict do nothing;
  end if;
end;
$$;
create function link_names_term() returns trigger language plpgsql as $$
begin
  perform link_names_new(new.org_id, array[new.name] || new.aliases);
  return null;
end;
$$;
create trigger link_names_terms after insert on glossary_terms for each row execute function link_names_term();
create function link_names_person() returns trigger language plpgsql as $$
begin
  perform link_names_new(new.org_id, array[new.display_name]);
  return null;
end;
$$;
create trigger link_names_people after insert or update of display_name on users for each row when (new.display_name like '% %' and new.disabled_at is null) execute function link_names_person();

-- A key written before its item was filed finds it once the item takes the key.
create function links_key_held() returns trigger language plpgsql as $$
begin
  update links set target_id = new.item_id where org_id = new.org_id and target_id is null and rel = 'names' and target_ref = new.key;
  return null;
end;
$$;
create trigger links_keys after insert or update on item_keys for each row execute function links_key_held();

-- A day that is gone takes its links with it.
create function links_day_gone() returns trigger language plpgsql as $$
begin
  delete from links where source_id = old.workspace_id || '/' || old.day;
  return null;
end;
$$;
create trigger links_days after delete on journal_days for each row execute function links_day_gone();

analyze links;

-- What was saved before this is read once, a batch a job, once the release that knows the job has taken over.
insert into jobs (id, org_id, kind, payload, run_at, max_attempts, dedupe_key)
  select md5(random()::text || o.id), o.id, 'link-names', '{"all": true}', now() + interval '10 minutes', 3, 'link-names:' || o.id from orgs o
   where exists (select 1 from documents where org_id = o.id) or exists (select 1 from item_rows where org_id = o.id)
      or exists (select 1 from decisions where org_id = o.id) or exists (select 1 from journal_days where org_id = o.id)
  on conflict do nothing;
