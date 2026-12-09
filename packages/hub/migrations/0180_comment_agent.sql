-- The agent that wrote a comment beside its person (VAN-2009), such as
-- sprout for Sprout's answer to a comment that called it; null for a
-- comment the person wrote.
alter table comments add column agent text;
