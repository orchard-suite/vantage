-- A run is something you can read (VAN-3074). Every item event an agent
-- makes names its run, one working session of one agent (VAN-2009); a
-- person's own act names none. The runs table is kept by the append that
-- writes each event: who the run acts for, its agent, when it started and
-- last acted, how many events it made, and the hand-out it was given.
alter table item_events add column run text;
create index item_events_run on item_events (org_id, run, position) where run is not null;

create table runs (
  org_id text not null references orgs(id),
  id text not null,
  user_id text,
  agent_id text,
  started_at timestamptz not null,
  last_at timestamptz not null,
  events int not null default 0,
  handout jsonb,
  primary key (org_id, id)
);
create index runs_last on runs (org_id, last_at desc);

-- Agent events made before this release take the run of the claim their
-- actor last took on the same item, while that claim or its renewals still
-- held it. Events no claim covered stay without a run.
with claims as (
  select c.position, c.item_id, c.actor_id, c.data->>'run' as run,
         lead(c.position) over (partition by c.item_id order by c.position) as next_claim
    from item_events c
   where c.type = 'claimed' and c.data ? 'run' and c.data->>'run' not like 'user:%'
), held as (
  select k.*, (select max((r.data->>'until')::timestamptz) from item_events r
                where r.item_id = k.item_id and r.position >= k.position
                  and (k.next_claim is null or r.position < k.next_claim)
                  and r.type in ('claimed', 'renewed')) as until
    from claims k
)
update item_events e set run = h.run
  from held h
 where e.item_id = h.item_id and e.position >= h.position
   and (h.next_claim is null or e.position < h.next_claim)
   and e.actor_id is not distinct from h.actor_id and e.actor_kind = 'agent'
   and e.at <= h.until;

insert into runs (org_id, id, user_id, agent_id, started_at, last_at, events)
select org_id, run,
       (array_agg(actor_id order by position))[1],
       (array_agg(agent_id order by position) filter (where agent_id is not null))[1],
       min(at), max(at), count(*)
  from item_events where run is not null
 group by org_id, run;
