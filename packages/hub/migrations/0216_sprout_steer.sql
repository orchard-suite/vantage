-- A message its person sent while a turn ran on a host goes into that turn,
-- as an instruction the agent reads between its steps (ORC-0077 point 12).
-- steered is the turn it went into; a message the agent let go unread waits
-- again, and keeps it, since the conversation shows it already.
alter table sprout_queue add column steered text;
