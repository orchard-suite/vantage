-- The title of the action the hub itself asked a run of, to fulfil a request
-- (VAN-3163): a run names its action by id, and a person reads its title. The
-- title is kept as it was when the run was asked.
alter table catalog_runs add column asked text;
