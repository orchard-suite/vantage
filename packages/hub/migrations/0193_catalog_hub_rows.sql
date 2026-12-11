-- The catalog push carries what the hub holds around its workspaces
-- (ORC-1001): who belongs to each, its runs, teams, listening machines,
-- tokens, saved queries, guest links, bundles, status editions, and
-- mirrors. A change to what the catalog shows of one queues a push, as
-- every other kind does. What moves often and shows only as a count or a
-- day (a run's last act, a machine's beat, a token's use, a document's
-- save) does not: the daily push carries it.
create trigger catalog_push_grants after insert or update or delete on grants for each row execute function catalog_push_queue();
create trigger catalog_push_teams after insert or update or delete on teams for each row execute function catalog_push_queue();
create trigger catalog_push_team_members after insert or delete on team_members for each row execute function catalog_push_queue();
create trigger catalog_push_runs after insert or delete or update of ended, handout, seat, agent_id, user_id on runs for each row execute function catalog_push_queue();
create trigger catalog_push_listeners after insert or delete or update of machine, apps on listeners for each row execute function catalog_push_queue();
create trigger catalog_push_tokens after insert or delete or update of name, revoked_at, expires_at on tokens for each row execute function catalog_push_queue();
create trigger catalog_push_saved_queries after insert or delete or update of name, slug, owner_id, workspace_id on saved_queries for each row execute function catalog_push_queue();
create trigger catalog_push_guest_links after insert or delete or update of revoked_at, expires_at on guest_links for each row execute function catalog_push_queue();
create trigger catalog_push_bundles after insert or delete or update of name, slug, stewards, listed on bundles for each row execute function catalog_push_queue();
create trigger catalog_push_status_editions after insert or delete or update of state, since, until, owner_id, published_at on status_editions for each row execute function catalog_push_queue();
create trigger catalog_push_workspace_mirrors after insert or delete or update of tracker, site, project, live, cut_at on workspace_mirrors for each row execute function catalog_push_queue();
create trigger catalog_push_scopes after insert or delete or update of name, kind, parent, steward on scopes for each row execute function catalog_push_queue();
