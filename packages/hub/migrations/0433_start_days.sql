-- A plan may start by itself on its day, on its person's word (VAN-3211):
-- `auto` keeps whose word it is, folded from its `self-start` events like
-- every other column of an item's row.
--
-- And a card never asks with a choice that only says nothing happens
-- (VAN-3201). A Start card keeps Start alone, and a question that wants a
-- yes or a choice loses the one that changes nothing; what that choice
-- said becomes what the card says goes on until it is answered. The same
-- rule reads each question's event from now on (question-shape.ts), so a
-- row folded again says what this leaves.
-- locks: orgs, workspaces, users, items, item_rows
with each_q as (
  select i.id, q.value as q, q.ordinality as at
    from item_rows i cross join lateral jsonb_array_elements(i.questions) with ordinality q
   where i.questions <> '[]'
), parted as (
  select e.id, e.at, e.q,
         jsonb_agg(c.value order by c.ordinality) filter (where not idle.it) as kept,
         (array_agg(c.value ->> 'line' order by c.ordinality) filter (where idle.it))[1] as says
    from each_q e
    cross join lateral jsonb_array_elements(case when jsonb_typeof(e.q -> 'choices') = 'array' then e.q -> 'choices' else '[]' end) with ordinality c
    cross join lateral (select case
      when e.q ? 'start' then c.ordinality > 1
      when e.q ->> 'asks' in ('ruling', 'yours') then false
      else btrim(coalesce(c.value ->> 'says', c.value ->> 'label')) ~* '^(no,? (thanks|thank you|leave it)|no change|not (right )?(now|yet|today)|(maybe |decide )?later|wait|hold off|skip( (it|this))?|do nothing|nothing|leave (it|this|that|them|things|everything)( (alone|be|off|open|as (it|they|things) (is|are)|as is))?|keep (it|this|them|things|everything) as (is|(it|they) (is|are)))( for now)?[.!]?$'
        or (e.q ->> 'asks' = 'yes' and btrim(coalesce(c.value ->> 'says', c.value ->> 'label')) ~* '^no\y')
      end as it) idle
   where not (e.q ? 'gate' or e.q ? 'approval' or e.q ? 'step' or e.q ? 'helped' or e.q ? 'rate')
   group by e.id, e.at, e.q
), fixed as (
  select id, at, q || jsonb_build_object('choices', kept, 'silent', coalesce(q ->> 'silent', says)) as q from parted where kept is not null and says is not null
), whole as (
  select e.id, jsonb_agg(coalesce(f.q, e.q) order by e.at) as questions from each_q e left join fixed f on f.id = e.id and f.at = e.at
   where e.id in (select id from fixed) group by e.id
)
update item_rows i set questions = w.questions from whole w where w.id = i.id;

alter table item_rows add column auto jsonb;
comment on column item_rows.auto is 'a plan that starts by itself on its day: whose word it is, and when it did';
create index item_rows_auto on item_rows (org_id) where auto is not null;
create or replace view items as select * from item_rows where discarded is null;
analyze item_rows;
