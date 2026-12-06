-- The person cleared the session before this message: the turn that takes
-- it begins a new Claude Code session, which sees nothing said before it.
alter table sprout_queue add column fresh boolean not null default false;

-- The person pressed Resume on a turn the hub cut short: this message is
-- that turn's own, sent again, and its turn goes on with the one it names.
alter table sprout_queue add column resumes text;
