-- How a run was paid, as its runtime says: by the token (an API key, a
-- cloud's model service, or a gateway that bills it) or by a subscription
-- that meters no token. A gateway counts only work paid by the token, so
-- the Money room compares the gateway's count with those reports alone. A
-- report that does not say counts as paid by the token.
alter table run_spend add column paid text check (paid in ('tokens', 'subscription'));
analyze run_spend;
