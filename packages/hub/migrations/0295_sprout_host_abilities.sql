-- What a host can do, as its last hello named it (ORC-0077, "How the contract
-- grows"): the hub asks a host only for what it named. A host that names
-- nothing does the contract's verbs alone.
alter table sprout_hosts add column can text[] not null default '{}';
alter table sprout_shared_hosts add column can text[] not null default '{}';
