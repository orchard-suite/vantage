-- A conversation whose host began a new session for it tells that session
-- what was said before, from the hub's record, with the next message it is
-- handed (ORC-0063, Design). One that waited to say it knew nothing goes on
-- to be told instead.
alter table sprout_hosted rename column fresh to recall;
