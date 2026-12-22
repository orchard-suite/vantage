-- An item names a thing in the estate's catalog it is about, as a bound box names it (VAN-3160).
alter table item_links drop constraint item_links_rel_check;
alter table item_links add constraint item_links_rel_check check (rel in ('came-from', 'part-of', 'waits-on', 'toward', 'relates', 'duplicates', 'threatens', 'became', 'follows', 'box', 'view', 'decision', 'proof', 'adds', 'changes', 'retires', 'about'));
