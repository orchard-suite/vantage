-- One problem for each app and way it fails (VAN-5021 point 19). It was one
-- for each spelling of a call, so one cause filled a page. A problem now
-- holds the acts that fail its way, and an act of the hub has one name,
-- whichever door the call came through.
-- locks: sprout_day_counts, sprout_tool_fails, sprout_problems, sprout_incidents
create function pg_temp.one_act(app text, act text) returns text language sql immutable as $$
  select case
    when app = 'vantage' then regexp_replace(regexp_replace(act, '^([A-Z]+) /api/v1/', '\1 /'), '^(GET|POST) /text/(outline|find|read|patch|write)$', 'vantage_\2')
    when app = 'web' and act = 'fetch' then 'open_page'
    else act end
$$;

with old as (
  delete from sprout_day_counts where what in ('act', 'job-act') and key like '%/%'
     and pg_temp.one_act(split_part(key, '/', 1), substr(key, strpos(key, '/') + 1)) <> substr(key, strpos(key, '/') + 1)
  returning org_id, day, what, split_part(key, '/', 1) || '/' || pg_temp.one_act(split_part(key, '/', 1), substr(key, strpos(key, '/') + 1)) as key, n, total
)
insert into sprout_day_counts (org_id, day, what, key, n, total)
select org_id, day, what, key, sum(n), sum(total) from old group by org_id, day, what, key
on conflict (org_id, day, what, key) do update set n = sprout_day_counts.n + excluded.n, total = sprout_day_counts.total + excluded.total;

update sprout_tool_fails set act = pg_temp.one_act(app, act) where app in ('vantage', 'web') and pg_temp.one_act(app, act) <> act;

alter table sprout_problems add column acts text[];
drop index sprout_problems_open;
-- The oldest of those with one cause holds them all, and the rest go.
with all_of as (
  select org_id, app, kind, state = 'closed' as shut, (array_agg(id order by began_at, id))[1] as id, array_agg(distinct pg_temp.one_act(app, act)) as acts,
         max(last_at) as last_at, max(closed_at) as closed_at, bool_or(state = 'open') as unheld
    from sprout_problems group by org_id, app, kind, state = 'closed'
)
update sprout_problems p set acts = a.acts, last_at = a.last_at, closed_at = a.closed_at, state = case when a.shut then 'closed' when a.unheld then 'open' else 'fixing' end
  from all_of a where a.id = p.id;
delete from sprout_incidents i using sprout_problems p where i.kind = 'app' and p.id = i.says and p.acts is null;
delete from sprout_problems where acts is null;
-- An organization that keeps Sprout off the web chose it, so a page it could not open is no failure.
update sprout_problems p set state = 'closed', closed_at = now(), note = 'The organization keeps Sprout off the web.'
 where p.app = 'web' and p.kind = 'other' and p.state <> 'closed';
update sprout_incidents i set what = p.app || '/' || p.kind from sprout_problems p where i.kind = 'app' and p.id = i.says;
alter table sprout_problems alter column acts set not null, drop column act;
create unique index sprout_problems_open on sprout_problems (org_id, app, kind) where state <> 'closed';
drop function pg_temp.one_act(text, text);
analyze sprout_problems;
