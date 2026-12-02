-- An organization's defaults for its people's settings (VAN-5017): an
-- admin sets one, and a person who never set their own follows it. A
-- person's own choice wins, then this, then the hub's built-in default
-- (src/prefs/model.ts). One row per organization and setting name.
create table org_prefs (
  org_id text not null references orgs(id),
  name text not null,
  value jsonb not null,
  updated_by text,
  updated_at timestamptz not null default now(),
  primary key (org_id, name)
);
