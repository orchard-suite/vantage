-- What is new in a wake of the chief of staff (VAN-5041 point 15): one line
-- for each thing, as the chat draws it to its person. The message keeps the
-- words the agent reads.
alter table sprout_queue add column news jsonb;
