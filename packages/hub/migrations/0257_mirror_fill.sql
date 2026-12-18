-- The tracker fields a mirror's items do not carry yet: each one whose
-- label the hub declared on a kind that already held items. While a field
-- is here the hub asks the mirror's connector to read it alone across
-- every ticket, a share each run, and lets it go when a run says it
-- reached the last ticket.
alter table workspace_mirrors add column fill text[] not null default '{}';
