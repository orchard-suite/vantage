-- A record keeps two parts apart (VAN-0015): its Decision, what its person
-- decided, which binds; and its Design, what the writing agent worked out,
-- which is advice. `said` holds the words of its person the Decision rests
-- on, as the agent that wrote it heard them.
alter table decisions add column design text not null default '';
alter table decisions add column said jsonb not null default '[]';

-- Which agent wrote a revision, null for a write by a person's own hand: the
-- hub tells a person's own words from an agent's by who wrote them.
alter table decision_revisions add column agent text;

-- A record already written in the two-part shape kept its Design under a
-- `## Design` heading inside its Decision. That part moves to its own
-- column. What the record decides did not change, so its substance moves
-- with it everywhere an approved item or a revision pinned it (VAN-3111):
-- no work goes stale from the move.
create temporary table design_split on commit drop as
  select d.id,
         d.substance as was_v,
         btrim(left(d.decision, strpos(d.decision, E'\n## Design\n') - 1), E' \n\t') as head,
         btrim(substr(d.decision, strpos(d.decision, E'\n## Design\n') + length(E'\n## Design\n')), E' \n\t') as tail,
         null::text as next_v
    from decisions d
   where strpos(d.decision, E'\n## Design\n') > 0;

update design_split s set next_v = decision_substance(d.title, d.status, s.head, d.consequences, d.position, d.superseded_by_id) from decisions d where d.id = s.id;

update decisions d set decision = s.head, design = s.tail, substance = s.next_v from design_split s where d.id = s.id;

update decision_revisions r set substance = s.next_v from design_split s where r.decision_id = s.id and r.substance = s.was_v;

update item_rows i
   set footing = jsonb_set(
         i.footing,
         '{records}',
         (select jsonb_agg(case when s.id is null then x.e else jsonb_set(x.e, '{v}', to_jsonb(s.next_v)) end order by x.ord)
            from jsonb_array_elements(i.footing -> 'records') with ordinality x(e, ord)
            left join design_split s on s.id = x.e ->> 'id' and s.was_v = x.e ->> 'v'))
 where i.footing is not null
   and jsonb_typeof(i.footing -> 'records') = 'array'
   and exists (select 1 from jsonb_array_elements(i.footing -> 'records') e join design_split s on s.id = e ->> 'id' and s.was_v = e ->> 'v');

-- The hub reads which revisions a person wrote by this column.
analyze decision_revisions;
