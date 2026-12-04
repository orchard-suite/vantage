-- The link index (VAN-3045): every link between things, kept by the
-- target's id, so every thing shows what links to it and a move rewrites
-- every link the index knows. It grows out of the citation index
-- (VAN-3002) and takes in what documents name in each other (VAN-3040):
--
--   source   the thing that links: a document (its head version) or a record
--   place    where in it: a box, a page or a deck (view), a record's field (body, related)
--   rel      cites (a record), box, link, or figure (another document's box, view, heading, or picture), or beside (a page read beside a picture)
--   target   the thing it links to, by id; null while the text names nothing yet
--
-- An item's links (item_links) and a record's governs links
-- (decision_links) are their own stores of record; link_index reads all
-- three as one.

create table links (
  org_id text not null references orgs(id) on delete cascade,
  source_kind text not null check (source_kind in ('document', 'record')),
  source_id text not null,
  version_id text,
  place_kind text not null check (place_kind in ('box', 'page', 'view', 'related', 'body')),
  place_id text not null,
  rel text not null check (rel in ('cites', 'box', 'link', 'figure', 'beside')),
  target_id text,
  -- What the source names, in its canonical text: PREFIX-NNNN, adr:<ULID>, or a box, view, or view#heading of the target document.
  target_ref text not null,
  -- As the source writes it.
  written_as text not null
);
create index links_target on links (target_id);
create index links_source on links (source_id);
create index links_pending on links (org_id, target_ref) where target_id is null;

insert into links (org_id, source_kind, source_id, version_id, place_kind, place_id, rel, target_id, target_ref, written_as)
  select org_id, case when document_id is not null then 'document' else 'record' end, coalesce(document_id, source_decision_id), version_id, place_kind, place_id, 'cites', decision_id, cited_ref, cited_as
    from decision_citations;
insert into links (org_id, source_kind, source_id, version_id, place_kind, place_id, rel, target_id, target_ref, written_as)
  select d.org_id, 'document', l.document_id, d.head_version_id, 'view', l.view_id, l.kind, l.target_document_id, l.ref, l.ref
    from document_links l join documents d on d.id = l.document_id;

drop table decision_citations;
drop table document_links;

-- A source that is gone takes its links with it; a link to a thing that is gone waits, as one that names nothing yet.
create function links_gone() returns trigger language plpgsql as $$
begin
  delete from links where source_id = old.id;
  update links set target_id = null where target_id = old.id;
  return null;
end;
$$;
create trigger links_documents after delete on documents for each row execute function links_gone();
create trigger links_records after delete on decisions for each row execute function links_gone();

-- Every link between things, from every store that keeps one. It reads
-- item_rows, not the items view, so a migration may drop and remake that view.
create view link_index as
  select org_id, source_kind, source_id, place_kind, place_id, rel, target_id, target_ref, written_as from links
  union all
  select i.org_id, 'item', l.item_id, 'item', l.rel, l.rel, t.id, case when l.target like '%#%' then split_part(l.target, '#', 2) else l.target end, l.target
    from item_links l join item_rows i on i.id = l.item_id and i.discarded is null left join things t on t.id = split_part(l.target, '#', 1)
  union all
  select d.org_id, 'record', l.decision_id, 'governs', l.target_kind, 'governs', l.document_id, l.target_id, l.target_id
    from decision_links l join decisions d on d.id = l.decision_id;
