-- A saved instruction text is live at once, and no check runs (VAN-5042
-- point 14, VAN-5046 point 6). A version that waited for a check, or failed
-- one, is kept in the history as past, so it still restores in one act.
update sprout_layers set state = 'past', settled_at = coalesce(settled_at, now()) where state in ('checking', 'failed');
drop index sprout_layers_checking;
alter table sprout_layers drop constraint sprout_layers_state_check;
alter table sprout_layers add constraint sprout_layers_state_check check (state in ('live', 'past'));
alter table sprout_layers drop column verdict, drop column checker, drop column checker_until;
