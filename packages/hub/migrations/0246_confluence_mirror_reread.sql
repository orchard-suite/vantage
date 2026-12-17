-- A Confluence mirror's runs lost every page with a picture or a link to a
-- missing heading, and a run reads only what changed since, so no run would
-- send those pages again. Every live Confluence mirror owes a full read: its
-- next runs read every page again, and the run that finishes clears the mark.
update workspace_mirrors set read_all = true where tracker = 'confluence' and live;
