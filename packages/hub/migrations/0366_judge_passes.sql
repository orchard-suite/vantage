-- When each timed read of the hub's judge is next due, kept once for every
-- copy of the worker. Two copies on one timer each read the same rows and
-- paid the model twice, and a copy a release replaced started its wait over.
create table judge_passes (
  pass text primary key,
  next_at timestamptz not null
);
