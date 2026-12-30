-- Work an agent left running ends with the session it ran in, and the hub now
-- writes that end as the conversation closes on its host (hosted-cut.ts).
-- Conversations that closed before show such work as running still: each
-- piece of it ends here.
with last as (
  select distinct on (e.conversation_id, e.body ->> 'task') e.conversation_id, e.body ->> 'task' as task, e.body ->> 'kind' as kind, e.seq
    from sprout_events e
   where e.body ->> 'kind' in ('task.started', 'task.ended')
     and not exists (select 1 from sprout_hosted h where h.conversation_id = e.conversation_id and h.state <> 'closed')
   order by e.conversation_id, e.body ->> 'task', e.seq desc
), left_open as (
  select conversation_id, task, row_number() over (partition by conversation_id order by seq) as n from last where kind = 'task.started'
), counted as (
  select conversation_id, count(*) as n from left_open group by conversation_id
), moved as (
  update sprout_conversation_rows c set seq = c.seq + o.n from counted o where c.id = o.conversation_id returning c.id, c.seq - o.n as base
)
insert into sprout_events (conversation_id, seq, body)
select o.conversation_id, m.base + o.n, jsonb_build_object('kind', 'task.ended', 'task', o.task, 'status', 'stopped', 'summary', '', 'cut', true)
  from left_open o join moved m on m.id = o.conversation_id;
