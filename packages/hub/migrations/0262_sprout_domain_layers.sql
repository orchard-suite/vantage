-- A domain's layer of instructions (ORC-0080 point 7): words for everyone
-- who holds the Toolshed pack of the same name. It is kept under the
-- domain's name in the one history of instruction text, beside the
-- estate's, each persona's, and each workspace's.
alter table sprout_layers add column domain text;
alter table sprout_layers drop constraint sprout_layers_one_owner;
alter table sprout_layers add constraint sprout_layers_one_owner check (num_nonnulls(workspace_id, persona, domain) <= 1);
drop index sprout_layers_version;
drop index sprout_layers_live;
create unique index sprout_layers_version on sprout_layers (org_id, coalesce(workspace_id, ''), coalesce(persona, ''), coalesce(domain, ''), version);
-- One live version per layer.
create unique index sprout_layers_live on sprout_layers (org_id, coalesce(workspace_id, ''), coalesce(persona, ''), coalesce(domain, '')) where state = 'live';
