-- A title is read against the first line under it and by the rule of its
-- day (VAN-3150). A row keeps both, so a title is read again when its
-- opening is rewritten or the rule for titles changes, and never otherwise.
alter table title_reads add column rule int not null default 1;
alter table title_reads add column opening text not null default '';
analyze title_reads;
