-- Each conversation's place in its person's list (VAN-5027): pinned and
-- where among the pins, where it was moved among the rest, settled,
-- snoozed until a time, the person's last visit, when they last wrote and
-- when Sprout last answered, when its state last changed, and the
-- conversation it was forked from or opened beside as a side chat.
alter table sprout_conversations
  add column pinned_at timestamptz,
  add column pin_key text,
  add column active_key text,
  add column settled_at timestamptz,
  add column unsettled_at timestamptz,
  add column snoozed_until timestamptz,
  add column snoozed_at timestamptz,
  add column visited_at timestamptz,
  add column sent_at timestamptz,
  add column ended_at timestamptz,
  add column state_at timestamptz,
  add column forked_from text references sprout_conversations(id) on delete set null,
  add column side boolean not null default false;
-- A conversation's delete sets its forks' link to null, so the forks are found by it.
create index sprout_conversations_forks on sprout_conversations (forked_from) where forked_from is not null;
analyze sprout_conversations;
