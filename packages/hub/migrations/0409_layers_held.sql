-- A place's instructions are asked for by every call that touches it, and
-- change only as somebody saves them, so each process holds them under a
-- number of their own (VAN-3123 point 4, VANW-7788).
-- locks: sprout_layers
create trigger shared_layers after insert or delete on sprout_layers for each row execute function shared_bump('layers');
create trigger shared_layers_changed after update on sprout_layers for each row when (old.* is distinct from new.*) execute function shared_bump('layers');
