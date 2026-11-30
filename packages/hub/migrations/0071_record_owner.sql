-- A record names who drafted it and who owns it (VAN-3073). The owner is
-- one person, by email or name, whose authority the record needs; a
-- proposed record with an owner waits on them alone. A pending promotion
-- is a move to another scope that waits on its new owner while the
-- accepted record stands where it is.
alter table decisions add column authors jsonb not null default '[]'::jsonb;
alter table decisions add column owner text;
alter table decisions add column promotion jsonb;

-- Every record so far names the person who created it as its author.
update decisions d set authors = jsonb_build_array(coalesce(u.email, u.display_name, u.subject))
  from users u where u.id = d.created_by and coalesce(u.email, u.display_name, u.subject) is not null;
