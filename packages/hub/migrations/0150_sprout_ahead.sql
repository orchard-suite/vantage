-- When a person sent a waiting message ahead of the rest of its
-- conversation: the next turn takes it first, and the answer under way
-- stops for it. Empty for a message that waits its turn.
alter table sprout_queue add column ahead timestamptz;
