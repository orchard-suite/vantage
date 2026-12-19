-- Every version of a person's own layer (VAN-5081 point 7): their standing
-- instructions and their facts. The live value stays in person_prefs; each
-- save, import, restore, and clear adds a version here. The original is
-- what the person's own instruction file held when it was first brought
-- in; it is kept aside when the person had already saved their own.
create table person_pref_versions (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  name text not null check (name in ('sprout.instructions', 'person.facts')),
  version integer not null,
  value jsonb not null,
  via text not null check (via in ('save', 'import', 'restore', 'clear')),
  original boolean not null default false,
  applied boolean not null default true,
  created_at timestamptz not null default now()
);
create unique index person_pref_versions_version on person_pref_versions (user_id, name, version);
-- One original per person.
create unique index person_pref_versions_original on person_pref_versions (user_id) where original;

-- What each person holds now is their first version.
insert into person_pref_versions (id, user_id, name, version, value, via, created_at)
  select 'ppv_' || md5(user_id || name), user_id, name, 1, value, 'save', updated_at
    from person_prefs where name in ('sprout.instructions', 'person.facts');

alter table ai_asks drop constraint ai_asks_ask_check;
alter table ai_asks add constraint ai_asks_ask_check check (ask in ('reword', 'title', 'summary', 'desk', 'explain', 'standing'));
