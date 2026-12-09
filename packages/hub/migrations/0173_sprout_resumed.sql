-- A turn that ran in a session resumed from the database (VAN-5042 point 9):
-- its cache reads show whether the model's cache outlived the process.
alter table sprout_turns add column resumed boolean not null default false;
