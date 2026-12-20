-- An act a conversation on the shared host holds for its person's Send
-- (GRF-2014): the runtime's gate holds a served tool's act by its shape,
-- and the hub keeps its inputs as the card, as it keeps an act of its own.
alter table sprout_acts drop constraint sprout_acts_via_check;
alter table sprout_acts add constraint sprout_acts_via_check check (via in ('hub', 'gate', 'host'));
alter table sprout_act_counts drop constraint sprout_act_counts_via_check;
alter table sprout_act_counts add constraint sprout_act_counts_via_check check (via in ('hub', 'gate', 'host'));
