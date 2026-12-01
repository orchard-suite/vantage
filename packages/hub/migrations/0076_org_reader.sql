-- An org reader opens every workspace as a viewer and changes nothing
-- (VAN-3081). An org admin grants the role and takes it away.
alter table users add column is_reader boolean not null default false;
