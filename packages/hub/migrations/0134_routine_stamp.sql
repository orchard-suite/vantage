-- A routine whose act is to stamp a starter (VAN-0007): the plan it copies
-- and the anchor rule, null for a routine that sets its agent to work.
alter table routines add column stamp jsonb;
