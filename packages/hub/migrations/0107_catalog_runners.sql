-- The catalog push (VAN-3021) carries what runs on its own: agents,
-- routines, job installs, connectors, and publications (ORC-0062). A change
-- to what the catalog shows of one queues a push, as every other kind does;
-- a connector's or a publication's last run alone does not.
create trigger catalog_push_agents after insert or delete or update of name, client, host, user_id, revoked_at on agents for each row execute function catalog_push_queue();
create trigger catalog_push_routines after insert or update or delete on routines for each row execute function catalog_push_queue();
create trigger catalog_push_job_installs after insert or update or delete on job_installs for each row execute function catalog_push_queue();
create trigger catalog_push_sources after insert or delete or update of name, slug, connector, workspace_id, every_minutes, enabled, approval on sources for each row execute function catalog_push_queue();
create trigger catalog_push_publications after insert or delete or update of name, workspace_id, document_id, target, formats, trigger, audience, enabled, approval on publications for each row execute function catalog_push_queue();
