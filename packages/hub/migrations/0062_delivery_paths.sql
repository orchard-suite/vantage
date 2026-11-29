-- Delivery paths and who may approve (VAN-3059, VAN-2013). An item keeps
-- the agent that asked for it, who submitted the work it waits on, and the
-- state it came from, all folded from its events. Deployments a catalog
-- connector read are kept per source, so the git connector can ask which
-- of them carry a commit, and a stage can say "deployed to production".
alter table items add column asker_agent text;
alter table items add column submitted jsonb;
alter table items add column entered_from text;

create table deployments (
  org_id text not null,
  source_id text not null references sources(id) on delete cascade,
  id text not null,
  repository text not null,
  environment text not null,
  sha text not null,
  at timestamptz not null,
  url text,
  -- Only a deployment that succeeded is evidence, and a failed one is kept for what may follow it.
  status text not null default 'succeeded',
  primary key (org_id, source_id, id)
);
create index deployments_by_repository on deployments (org_id, repository, environment, at);
