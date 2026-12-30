-- What a mirrored team uses in its tracker, and what Vantage does in each
-- thing's place (VAN-3052, VAN-3175). The mirror's own row holds the two
-- counts a space's header shows, so no page reads the report for them.
-- locks: workspaces, workspace_mirrors
create table workspace_mirror_reports (
  workspace_id text primary key references workspaces(id) on delete cascade,
  -- The team's use of its tracker, as the connector last read it.
  uses jsonb not null,
  -- The report worked out from it.
  report jsonb not null,
  kept_at timestamptz not null default now()
);
alter table workspace_mirrors add column uses_across integer;
alter table workspace_mirrors add column uses_total integer;
-- Every process holds the mirrors under the spaces' shared number, so the two
-- counts move it as the rest of what is held does.
drop trigger shared_mirrors_changed on workspace_mirrors;
create trigger shared_mirrors_changed after update on workspace_mirrors for each row when ((old.live, old.tracker, old.site, old.project, old.uses_across, old.uses_total) is distinct from (new.live, new.tracker, new.site, new.project, new.uses_across, new.uses_total)) execute function shared_bump('spaces');
