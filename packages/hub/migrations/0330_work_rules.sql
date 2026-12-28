-- The rules an organization sets for its work, held by each process under
-- one number (VAN-3123 point 4): how each scope steers, what each budget
-- allows, and which routines run. They change by a person's hand a few
-- times a day, and a page that says whether work may start reads all three.
-- A trigger moves the `rules` number in the writer's own transaction, as
-- 0302 does, and a write that changes nothing moves none.
-- locks: steering, budgets, routines

create trigger shared_steering after insert or delete on steering for each row execute function shared_bump('rules');
create trigger shared_steering_changed after update on steering for each row when (old.* is distinct from new.*) execute function shared_bump('rules');
create trigger shared_budgets after insert or delete on budgets for each row execute function shared_bump('rules');
create trigger shared_budgets_changed after update on budgets for each row when (old.* is distinct from new.*) execute function shared_bump('rules');
create trigger shared_routines after insert or delete on routines for each row execute function shared_bump('rules');
create trigger shared_routines_changed after update on routines for each row when (old.* is distinct from new.*) execute function shared_bump('rules');
