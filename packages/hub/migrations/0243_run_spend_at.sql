-- A money budget reads every run's spend in its window (VAN-3200): the
-- reports since the window began, across the organization's runs.
create index run_spend_at on run_spend (org_id, at);
