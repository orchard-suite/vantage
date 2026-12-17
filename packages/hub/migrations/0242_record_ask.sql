-- What a record asks the person it waits on (VAN-0024): the question in
-- plain words, its choices with what each costs, the writer's pick, and the
-- choice accepting it decides. A proposal carries one; the page and the
-- Inbox lead with it, and a choice is the ruling.
alter table decisions add column ask jsonb;
