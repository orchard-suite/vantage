-- Who may start builders in a space (VAN-2045): a right beside the author role, never
-- a role of its own. The space's owner always has it, and gives it to a
-- person or a team that writes the space by name. It lives on their grant,
-- so it ends with the grant, and with the author role: a write that makes
-- the grant anything else clears it. A grant to the whole organization
-- never holds it.
alter table grants add column starts boolean not null default false;

create function grant_starts() returns trigger language plpgsql as $$
begin
  if new.starts and (new.role <> 'author' or new.subject_kind = 'org') then
    new.starts := false;
  end if;
  return new;
end;
$$;
create trigger grant_starts before insert or update on grants for each row execute function grant_starts();

analyze grants;
