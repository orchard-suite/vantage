-- locks: orgs, users, sprout_conversation_rows, documents, recent_visits
-- A person's own files, as the hub knows them (VAN-5028): what they opened
-- here, what Sprout changed, what their work names, and the name list of
-- their own store. No file text and no preview link is ever kept, and a
-- person removed from the hub takes their rows with them.

-- Each file a person met here: opened, changed by Sprout, or named in their
-- work. file_id is the store's id, `<drive>~<item>` for one outside their own
-- drive. read_at is when the store last said these facts, as the person.
create table person_files (
  org_id text not null references orgs(id),
  user_id text not null references users(id) on delete cascade,
  file_id text not null,
  name text not null,
  home text not null default 'onedrive' check (home in ('onedrive', 'sharepoint')),
  place text not null default '',
  folder text not null default '',
  open_url text,
  size bigint,
  version text,
  modified_at timestamptz,
  opened_at timestamptz,
  read_at timestamptz not null default now(),
  primary key (user_id, file_id)
);
create index person_files_opened on person_files (user_id, opened_at desc) where opened_at is not null;
create index person_files_org on person_files (org_id);

-- Each change Sprout made to a person's file, whichever tool saved it.
-- version_before and version_after are the versions the store keeps from just
-- before and just after it, and stamp is the mark it left. A store may move a
-- file's mark with no change to its words, so stands is the newest mark that is
-- still this change: Undo is offered while the file holds it. checked is the
-- last mark the worker looked at. undo_from is the newest version when an Undo
-- began, so one a worker left midway is never done twice. The worker reads each
-- change from its store once (read_from_store).
create table file_changes (
  id text primary key,
  org_id text not null references orgs(id),
  user_id text not null references users(id) on delete cascade,
  file_id text not null,
  verb text not null check (verb in ('made', 'changed')),
  what text not null,
  version_before text,
  version_after text,
  stamp text,
  stands text,
  checked text,
  made_from text,
  made_from_id text,
  made_from_title text,
  conversation_id text references sprout_conversation_rows(id) on delete set null,
  call_id text,
  at timestamptz not null default now(),
  read_from_store boolean not null default false,
  tries int not null default 0,
  undo text check (undo in ('asked', 'done', 'refused')),
  undo_from text,
  undo_why text,
  undo_at timestamptz,
  taken_until timestamptz
);
create index file_changes_person on file_changes (user_id, at desc);
create index file_changes_file on file_changes (user_id, file_id, at desc);
create index file_changes_org on file_changes (org_id);
create index file_changes_conversation on file_changes (conversation_id) where conversation_id is not null;
create index file_changes_made_from on file_changes (made_from_id, user_id) where made_from_id is not null;
create index file_changes_due on file_changes (at) where undo = 'asked' or not read_from_store;
create index file_changes_moved on file_changes (user_id, at) where undo is null and version_after is not null;
create unique index file_changes_call on file_changes (conversation_id, call_id) where call_id is not null;

-- Which work names which file, as its text writes it: files/<id>, the file's
-- page here, or a link into the store.
create table file_mentions (
  org_id text not null references orgs(id),
  source_kind text not null check (source_kind in ('item', 'record', 'document')),
  source_id text not null,
  written text not null,
  primary key (source_kind, source_id, written)
);
create index file_mentions_written on file_mentions (org_id, written);

-- How far the worker has read each kind of work for the files it names.
create table file_mention_marks (
  org_id text not null references orgs(id),
  source_kind text not null,
  at timestamptz not null default 'epoch',
  id text not null default '',
  primary key (org_id, source_kind)
);

-- What a written name of a file is to one person: the file it opens for them,
-- or none when they may not open it, so nobody learns a name that way.
create table file_links (
  org_id text not null references orgs(id),
  user_id text not null references users(id) on delete cascade,
  written text not null,
  file_id text,
  read_at timestamptz not null default now(),
  primary key (user_id, written)
);
create index file_links_file on file_links (user_id, file_id) where file_id is not null;
create index file_links_org on file_links (org_id);

-- The name list: what a person's own drive holds, kept by the store's change
-- feed. walk is the reading that saw a row last, so a feed that starts over
-- drops what it did not see, and only once it is through.
create table drive_files (
  user_id text not null references users(id) on delete cascade,
  item_id text not null,
  name text not null,
  is_folder boolean not null default false,
  parent_id text,
  size bigint,
  modified_at timestamptz,
  open_url text,
  walk int not null default 1,
  primary key (user_id, item_id)
);
create index drive_files_newest on drive_files (user_id, modified_at desc, item_id) where not is_folder;

create table drive_marks (
  user_id text primary key references users(id) on delete cascade,
  org_id text not null references orgs(id),
  drive_id text,
  next text,
  walk int not null default 1,
  listed_at timestamptz,
  read_at timestamptz not null default 'epoch',
  looked_at timestamptz not null default now(),
  gap text check (gap in ('off', 'sign-in', 'failed', 'no-feed')),
  taken_until timestamptz
);
create index drive_marks_org on drive_marks (org_id);

-- A site's name in the store, for the line under a file's name.
create table drive_sites (
  org_id text not null references orgs(id),
  site_id text not null,
  name text not null,
  read_at timestamptz not null default now(),
  primary key (org_id, site_id)
);

-- Each file a person made from a page or a deck here: the version it was made
-- of and the stamp it was left at, so an update of a deck's PowerPoint copy
-- saves over that one file and never over a change made there. keep saves it
-- again by itself once the deck is quiet.
create table file_copies (
  id text primary key,
  org_id text not null references orgs(id),
  user_id text not null references users(id) on delete cascade,
  document_id text not null references documents(id) on delete cascade,
  file_id text not null,
  name text not null,
  made_of text not null,
  stamp text not null,
  version_id text,
  saved_at timestamptz not null default now(),
  keep boolean not null default false,
  state text not null default 'here' check (state in ('here', 'changed', 'gone')),
  changed_at timestamptz,
  asked_at timestamptz,
  asked_over boolean not null default false,
  why text,
  tries int not null default 0,
  taken_until timestamptz
);
create index file_copies_document on file_copies (document_id, user_id, saved_at desc);
create index file_copies_due on file_copies (saved_at) where asked_at is not null or keep or version_id is null;
create index file_copies_person on file_copies (user_id, file_id);
create index file_copies_org on file_copies (org_id);

alter table recent_visits drop constraint recent_visits_thing_check;
alter table recent_visits add constraint recent_visits_thing_check check (thing in ('item', 'record', 'doc', 'file'));

-- Recent names the files a person opened, so the frame's version moves with a
-- name (reader_versions, 0322). The worker reads a file's facts again and
-- again, and only a new name moves the number.
create function reader_files_bump() returns trigger language plpgsql as $$
begin
  insert into reader_versions (user_id, n)
    select distinct c.user_id, 1 from changed c join was w on w.user_id = c.user_id and w.file_id = c.file_id where w.name is distinct from c.name order by c.user_id
    on conflict (user_id) do update set n = reader_versions.n + 1;
  return null;
end;
$$;
create trigger reader_files_in after insert on person_files referencing new table as changed for each statement execute function reader_bump();
create trigger reader_files_up after update on person_files referencing old table as was new table as changed for each statement execute function reader_files_bump();
create trigger reader_files_out after delete on person_files referencing old table as changed for each statement execute function reader_bump();
