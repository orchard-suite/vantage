-- A comment on a sprint's review may be kept as a rule (VAN-3211): its person
-- turns that on as they write, and the finish writes the rule in the program's
-- standard, as a decision record of its own.
alter table page_comments add column rule boolean not null default false, add column record_id text;
