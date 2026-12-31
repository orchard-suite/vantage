/**
 * The SQL half of the one rule for whether a source moved (VAN-3221).
 * The item gate composes it into its own SQL when its module loads
 * (tracking/sql-rules.ts), so nothing is imported here.
 */

/**
 * SQL for a line (aliased `s`) whose source its id and version say moved:
 * a record that decides something else or is gone, an item whose body
 * changed, a box or a claim that says something new, a part of a document
 * that is gone, or an edition that changed a line of its standard. A line
 * that quotes, or names a part, is moved here only when its source is gone,
 * or is a record that held when the line was judged and no longer does.
 */
export const MOVED = `case s.source_kind
    when 'record' then not exists (select 1 from decisions sd where sd.id = s.source and case when s.quote is not null or s.part is not null then s.v not like 'held:%' or sd.status in ('proposed', 'accepted') or s.v is null else sd.substance is not distinct from s.v end)
    when 'item' then exists (select 1 from item_rows su where su.id = s.source and s.quote is null and s.part is null and su.body_id is distinct from s.v)
    when 'thing' then exists (select 1 from things st where st.id = s.source and (st.deleted_at is not null or (st.kind in ('box', 'claim') and s.quote is null and s.part is null and st.hash is distinct from s.v)))
    when 'standard' then s.quote is null and s.part is null and exists (select 1 from standard_editions se where se.org_id = s.org_id and se.scope = s.source and se.state = 'published' and se.version > s.v::int and se.changes @> '[{"what":"line"}]'::jsonb)
    else false end`;

/** The tables `MOVED` reads, beside the index itself. */
export const MOVED_READS = ['supports', 'decisions', 'item_rows', 'things', 'standard_editions'] as const;
