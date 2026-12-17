-- A Confluence mirror's runs still lost a page whose picture words held a
-- masked value, a page whose kept picture sat inside a line, and a page whose
-- files filled a version, and a run reads only what changed since, so no run
-- would send those pages again. Every live Confluence mirror owes a full read:
-- its next runs read every page again, and the run that finishes clears the mark.
update workspace_mirrors set read_all = true where tracker = 'confluence' and live;
