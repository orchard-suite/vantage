-- A kind's rules (VAN-3176). The rules themselves are data in the kind's
-- definition. kind_rules keeps what the hub knows of each beside it: when
-- it was made and last changed, how often it ran, and whether it stopped
-- after failing again and again. A trigger keeps one row for each rule of
-- a definition, whoever writes the definition: a rule that changed starts
-- fresh, and one taken away takes its row with it.
-- locks: orgs, item_kinds, notifications
create table kind_rules (
  kind_id text not null references item_kinds(id) on delete cascade,
  rule_id text not null,
  org_id text not null references orgs(id) on delete cascade,
  starts text not null check (starts in ('event', 'time', 'press', 'off')),
  hash text not null,
  made_at timestamptz not null default now(),
  changed_at timestamptz not null default now(),
  runs integer not null default 0,
  last_run_at timestamptz,
  failures integer not null default 0,
  last_error text,
  stopped_at timestamptz,
  primary key (kind_id, rule_id)
);
create index kind_rules_org on kind_rules (org_id, starts);

-- One run of a rule: what started it, how deep in a chain of rules it is,
-- and how it ended. An act names its run, so a rule that rule starts is
-- one deeper.
create table rule_runs (
  id text primary key,
  org_id text not null references orgs(id) on delete cascade,
  kind_id text not null references item_kinds(id) on delete cascade,
  rule_id text not null,
  cause jsonb not null,
  depth integer not null default 1,
  at timestamptz not null default now(),
  ended_at timestamptz,
  acts integer not null default 0,
  -- What each step that asks something answered for an item, asked once a run.
  chose jsonb not null default '{}'::jsonb,
  error text
);
create index rule_runs_rule on rule_runs (kind_id, rule_id, at desc);
create index rule_runs_at on rule_runs (at);

create table rule_cursors (
  org_id text primary key references orgs(id) on delete cascade,
  position bigint not null
);

create function kind_rules_follow() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and old.definition -> 'rules' is not distinct from new.definition -> 'rules' then
    return null;
  end if;
  delete from kind_rules r where r.kind_id = new.id
    and not exists (select 1 from jsonb_array_elements(coalesce(new.definition -> 'rules', '[]'::jsonb)) x where x ->> 'id' = r.rule_id);
  insert into kind_rules (kind_id, rule_id, org_id, starts, hash)
    select new.id, x ->> 'id', new.org_id,
           case when x ->> 'off' = 'true' then 'off' when x -> 'when' ? 'on' then 'event' when x -> 'when' ? 'at' then 'time' else 'press' end,
           md5(x::text)
      from jsonb_array_elements(coalesce(new.definition -> 'rules', '[]'::jsonb)) x
    on conflict (kind_id, rule_id) do update
      set starts = excluded.starts, hash = excluded.hash, changed_at = now(), failures = 0, last_error = null, stopped_at = null
      where kind_rules.hash <> excluded.hash;
  return null;
end;
$$;
create trigger kind_rules_follow after insert or update of definition on item_kinds for each row execute function kind_rules_follow();

-- What a rule tells a person, and that a rule of theirs stopped.
alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check check (kind in (
  'drift', 'review', 'publication-failed', 'mention',
  'assigned', 'delegated', 'waiting', 'question', 'answered', 'due-soon', 'overdue', 'lapsed', 'refused', 'insight', 'status', 'proof', 'ended',
  'bundle', 'bundle-ask', 'job', 'rule', 'request', 'token', 'tools', 'voice'
));
