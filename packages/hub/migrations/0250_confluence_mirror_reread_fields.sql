-- A Confluence mirror now reads a field's name as its cell's plain words, a
-- two-column table's heading row as no field, and makes only a leaf page an
-- item, and a run reads only what changed since, so no run would read the
-- pages it already kept again. Every live Confluence mirror owes a full read:
-- its next runs read every page again, meet each item by its page, and the
-- run that finishes clears the mark.
update workspace_mirrors set read_all = true where tracker = 'confluence' and live;
