-- The records an item's body cites go into the one citation index (VAN-0025),
-- as a document's and a record's do: a decision that would change a record
-- finds the work that rests on it there. New bodies are indexed as they are
-- saved; this fills the index for the bodies items hold now, by registry
-- prefix and number. A source names the item, and its version the body.
alter table links drop constraint links_source_kind_check;
alter table links add constraint links_source_kind_check check (source_kind in ('document', 'record', 'item'));

insert into links (org_id, source_kind, source_id, version_id, rel, target_id, target_ref, written_as, place_kind, place_id)
select distinct on (i.id, d.id) i.org_id, 'item', i.id, i.body_id, 'cites', d.id, g.prefix || '-' || lpad(d.number::text, 4, '0'), m[1] || '-' || m[2], 'body', 'body'
  from item_rows i
  join item_bodies b on b.id = i.body_id
  cross join lateral regexp_matches(b.text, '(?<![A-Za-z0-9-])([A-Z][A-Z0-9]{1,11})-([0-9]{4})(?![0-9A-Za-z])', 'g') m
  join decision_registries g on g.org_id = i.org_id and g.prefix = m[1]
  join decisions d on d.registry_id = g.id and d.number = m[2]::int
 where not exists (select 1 from links k where k.source_id = i.id and k.source_kind = 'item' and k.rel = 'cites');

analyze links;
