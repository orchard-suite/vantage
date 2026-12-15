-- An approval given in a pipeline meets a gate (VAN-3171 point 5). Each
-- deployment keeps who approved the run that made it, and when, as its
-- source read them, so the walk can pass a gate whose role one of them holds.
alter table deployments add column approvals jsonb;
