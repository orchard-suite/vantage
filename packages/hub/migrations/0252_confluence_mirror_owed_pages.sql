-- A Confluence mirror's page the hub could not save is owed: the hub keeps
-- why, and the mirror's connector reads that page again on every run until
-- it saves, so one page never makes the whole space read again.
alter table workspace_mirror_pages add column unsaved text;
-- A page whose own files failed its save was lost to the runs that read only
-- what changed. Every live Confluence mirror owes a full read once more: its
-- next runs read every page again, and the run that reads the last page
-- clears the mark, whatever pages it could not save.
update workspace_mirrors set read_all = true where tracker = 'confluence' and live;
analyze workspace_mirror_pages;
