-- The review job reaches the hub as `grader`, and the counts took that for
-- an app of its own. Its calls are the hub's, as every other job's are.
-- locks: sprout_day_counts, sprout_tool_fails, sprout_problems, sprout_incidents
create function pg_temp.hub_act(act text) returns text language sql immutable as $$
  select regexp_replace(regexp_replace(act, '^([A-Z]+) /api/v1/', '\1 /'), '^(GET|POST) /text/(outline|find|read|patch|write)$', 'vantage_\2')
$$;

with old as (
  delete from sprout_day_counts where what in ('act', 'job-act') and key like 'grader/%'
  returning org_id, day, what, 'vantage/' || pg_temp.hub_act(substr(key, 8)) as key, n, total
)
insert into sprout_day_counts (org_id, day, what, key, n, total)
select org_id, day, what, key, sum(n), sum(total) from old group by org_id, day, what, key
on conflict (org_id, day, what, key) do update set n = sprout_day_counts.n + excluded.n, total = sprout_day_counts.total + excluded.total;

update sprout_tool_fails set app = 'vantage', act = pg_temp.hub_act(act) where app = 'grader';

drop index sprout_problems_open;
create temp table one on commit drop as
  select org_id, kind, state = 'closed' as shut, (array_agg(id order by began_at, id))[1] as id, array_agg(id) as ids, max(last_at) as last_at, max(closed_at) as closed_at, bool_or(state = 'open') as unheld
    from sprout_problems where app in ('vantage', 'grader') group by org_id, kind, state = 'closed' having bool_or(app = 'grader');
update sprout_problems p set app = 'vantage', last_at = o.last_at, closed_at = o.closed_at,
       state = case when o.shut then 'closed' when o.unheld then 'open' else 'fixing' end,
       acts = (select array_agg(distinct pg_temp.hub_act(a)) from sprout_problems q, unnest(q.acts) a where q.id = any(o.ids))
  from one o where o.id = p.id;
delete from sprout_incidents i using one o where i.kind = 'app' and i.says = any(o.ids) and i.says <> o.id;
delete from sprout_problems p using one o where p.id = any(o.ids) and p.id <> o.id;
update sprout_incidents i set what = 'vantage/' || o.kind from one o where i.kind = 'app' and i.says = o.id;
create unique index sprout_problems_open on sprout_problems (org_id, app, kind) where state <> 'closed';
drop table one;
drop function pg_temp.hub_act(text);
