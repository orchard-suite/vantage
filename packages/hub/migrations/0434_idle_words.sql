-- Open cards lose the choices that say nothing happens in words the rule
-- did not know before: "Hold", "Keep it paused", "Leave it for later"
-- (VAN-0014 point 14). The rule itself is question-shape.ts.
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
      else btrim(coalesce(c.value ->> 'says', c.value ->> 'label')) ~* '^(no,? (thanks|thank you|leave it)|no change|not (right )?(now|yet|today)|(maybe |decide )?later|wait|hold( (it|this|that|them|things|everything|off|on))?|skip( (it|this))?|do nothing|nothing|leave (it|this|that|them|things|everything)( (alone|be|off|open|as (it|they|things) (is|are)|as is))?|keep (it|this|them|things|everything) (as (is|(it|they) (is|are))|for now)|(keep|leave) (it|this|that|them|things|everything) (paused|planned|parked|waiting|on hold|(for )?later))( for now)?[.!]?$'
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
