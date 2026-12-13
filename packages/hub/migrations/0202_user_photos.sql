-- A person's photo from their identity provider: the name of its bytes in
-- the blob store, its hash and type, read again at each sign-in. Null
-- draws their initials.
alter table users add column photo text;
