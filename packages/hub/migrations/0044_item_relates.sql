-- An item relates to another, or duplicates one (VAN-3024): two more
-- relations that name an item.
alter table item_links drop constraint item_links_rel_check;
alter table item_links add constraint item_links_rel_check check (rel in ('came-from', 'part-of', 'waits-on', 'toward', 'relates', 'duplicates', 'box', 'view', 'decision', 'proof', 'adds', 'changes', 'retires'));
