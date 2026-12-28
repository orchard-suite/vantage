-- Whether a conversation's host keeps it in its person's view for the hub: a
-- message that starts a builder's turn asks the host to, and the hub says
-- once it is through. Kept here, a builder the hub never let go of is found
-- at any time, and not only when its item changes.
alter table sprout_hosted add column in_view boolean not null default false;
-- What was let go of before this is not known, so the hub says it once more
-- of each builder that rests where nothing is left: a host told twice
-- changes nothing.
update sprout_hosted h set in_view = true
  from sprout_conversation_rows c, sprout_hosts s
 where c.id = h.conversation_id and c.works = 'start' and h.session is not null
   and s.org_id = c.org_id and s.user_id = c.user_id and s.machine = c.host and 'hold' = any(s.can);
analyze sprout_hosted;
