-- Who last changed a connector or a publication (VAN-2028), so one that
-- waits for an admin's approval says on the Desk whose edit it waits on.
-- Empty until the next change; until then the one who added it stands in.
alter table sources add column changed_by text references users(id) on delete set null;
alter table publications add column changed_by text references users(id) on delete set null;
