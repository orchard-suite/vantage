-- Which agent filed a clash between records, when one did: the Inbox names it as the clash's finder, never the hub.
alter table standard_conflicts add column filed_agent text;
