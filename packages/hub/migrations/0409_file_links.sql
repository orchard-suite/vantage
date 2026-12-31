-- A link to a file in a person's store shows its preview only where the
-- organization's people have file tools (VANW-1187). The frame says so, so
-- a switch that is turned moves the organization's settings number.
-- locks: tool_switches
create trigger shared_switches after insert or delete on tool_switches for each row execute function shared_bump('settings');
create trigger shared_switches_changed after update on tool_switches for each row when (old.is_on is distinct from new.is_on) execute function shared_bump('settings');
