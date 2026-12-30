-- A person the scope tree or a tracker names before they first sign in is a
-- placeholder (VAN-3024). Once it turns out to be somebody already here, the
-- placeholder is closed. It looked like a person who left, and kept its
-- address, so what another system knows by that address showed on it as well.
-- merged_into says whose it became. One closed before now is found by the
-- address its subject was made from, which its person holds since; one an
-- admin turned off still holds its own, and stays a person who left.
alter table users add column merged_into text references users(id) on delete cascade;
update users u set merged_into = a.user_id, email = null
  from person_addresses a
 where u.pending_since is not null and u.disabled_at is not null
   and a.org_id = u.org_id and a.address = substr(u.subject, length('pending:') + 1) and a.user_id <> u.id
   and not exists (select 1 from person_addresses own where own.user_id = u.id);
analyze users;
