-- A publication sends one document in its formats, or one bundle as a
-- static site (VAN-3089). A site publication is kept in the workspace it
-- was made from, whose authors manage it beside its bundle's stewards,
-- and names where the site is served and its telemetry, if any.

alter table publications alter column document_id drop not null;
alter table publications add column bundle_id text references bundles(id) on delete cascade;
alter table publications add column site jsonb;
alter table publications add constraint publications_one_source check ((document_id is null) <> (bundle_id is null));
create index publications_bundle on publications (bundle_id);
