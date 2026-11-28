-- Risks and requests ship as kinds (VAN-3029). A risk threatens items and
-- milestones, and a realized one links to the item or incident it became.
alter table item_links drop constraint item_links_rel_check;
alter table item_links add constraint item_links_rel_check check (rel in ('came-from', 'part-of', 'waits-on', 'toward', 'relates', 'duplicates', 'threatens', 'became', 'box', 'view', 'decision', 'proof', 'adds', 'changes', 'retires'));
