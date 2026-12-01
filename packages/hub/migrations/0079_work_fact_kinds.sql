-- A counted fact on an item keeps the item's kind (VAN-3081), so time to
-- ship by size reads each kind's sizes in that kind's own order and never
-- mixes two kinds' size labels in one list. Facts already counted take
-- their item's kind now; the hub's recounts write it from here on.
alter table work_facts add column kind_id text;
update work_facts f set kind_id = i.kind_id from items i where i.id = f.item_id;
