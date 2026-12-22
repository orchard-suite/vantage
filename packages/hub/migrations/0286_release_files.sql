-- The browser files each release published to the file store, so a page one
-- release drew keeps loading its own code after the next takes over. `files`
-- names the build's files, kept under one name for every release that built
-- the same bytes; `retired_at` is when a newer release took over, and a
-- release retired longer than the hub keeps one is cleared with the files no
-- other release names.
create table release_files (
  version text primary key,
  files text[] not null,
  published_at timestamptz not null default now(),
  retired_at timestamptz
);
