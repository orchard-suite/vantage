-- Badges (VAN-5101). What each person did is kept as deeds, one row for each
-- thing a deed was done to, read from the work itself or noted at the door.
-- What they earned is kept apart and only ever added to, so a rule that
-- changes, or work undone, never takes a badge back.
-- locks: sprout_conversation_rows, users, orgs, audit

create table badge_deeds (
  org_id text not null references orgs(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  deed text not null,
  thing text not null,
  -- The item the deed was read from: a change to it reads the deed again.
  item text not null default '',
  at timestamptz not null,
  -- For a deed that lasted: when it ended.
  until timestamptz,
  -- The day it fell on where the person was then; moving never changes it.
  day date not null,
  source text not null,
  -- The same deed may be read from two places; each keeps its own row.
  primary key (user_id, deed, thing, item, source)
);
create index badge_deeds_item on badge_deeds (item) where item <> '';
create index badge_deeds_source on badge_deeds (user_id, source);

-- One row for each person whose badges are kept: what waits to be read, and when each was last done.
create table badge_people (
  user_id text primary key references users(id) on delete cascade,
  org_id text not null references orgs(id) on delete cascade,
  -- When they first signed in here, as the hub first saw it: only they earn badges, and shares are of them.
  arrived_at timestamptz,
  -- Something of theirs moved: the groups of deeds to read again, then what they add up to.
  wanted_at timestamptz,
  groups text[] not null default '{}',
  full_at timestamptz,
  judged_at timestamptz,
  -- Their first look at their own badges: only from then do others see them.
  looked_at timestamptz,
  -- Their last look, and when they were last told of badges new to the list.
  seen_at timestamptz,
  list_told_at timestamptz,
  -- The badges they put first, in their order.
  picks text[] not null default '{}'
);
create index badge_people_wanted on badge_people (org_id, wanted_at) where wanted_at is not null;

create table badge_awards (
  org_id text not null references orgs(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  badge text not null,
  -- How many times prestige was pressed before it: 0 is the first round.
  round int not null default 0,
  -- 1 bronze, 2 silver, 3 gold; 1 for one earned once.
  level int not null,
  -- The count it asked for when it was given.
  need int not null,
  earned_at timestamptz not null,
  given_at timestamptz not null default now(),
  -- The first person here to reach it, by when they did it, for good.
  first_here boolean not null default false,
  told_at timestamptz,
  primary key (user_id, badge, round, level)
);
create index badge_awards_badge on badge_awards (org_id, badge, round, level, earned_at);

create table badge_presses (
  org_id text not null references orgs(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  badge text not null,
  round int not null,
  pressed_at timestamptz not null default now(),
  primary key (user_id, badge, round)
);

-- How many people signed in here hold each level, worked out again when that changes.
create table badge_holders (
  org_id text not null references orgs(id) on delete cascade,
  badge text not null,
  round int not null,
  level int not null,
  holders int not null,
  primary key (org_id, badge, round, level)
);

-- Good news about a badge someone holds: it became rare, or another person earned it after them.
create table badge_news (
  user_id text not null references users(id) on delete cascade,
  org_id text not null references orgs(id) on delete cascade,
  badge text not null,
  kind text not null check (kind in ('rare', 'followed')),
  at timestamptz not null default now(),
  told_at timestamptz,
  primary key (user_id, badge, kind)
);

-- Founding Member: given, never earned. A saved one shows only to the admins who may give it.
create table badge_founders (
  org_id text not null references orgs(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  words text not null,
  -- What a saved one waits for, in the admin's words; empty for one ready to give.
  waits_for text not null default '',
  saved_by text not null references users(id),
  saved_at timestamptz not null default now(),
  given_by text references users(id),
  given_at timestamptz,
  told_at timestamptz,
  primary key (org_id, user_id)
);

create table badge_orgs (
  org_id text primary key references orgs(id) on delete cascade,
  -- off: kept and hidden. practice: worked out where only admins see it. opening: everything is about to be
  -- given again, from the start. on: everyone's.
  state text not null default 'on' check (state in ('off', 'practice', 'opening', 'on')),
  opened_at timestamptz,
  people int not null default 0,
  founders_closed_at timestamptz,
  -- How far the audit log was read for what people did.
  audit_at timestamptz
);
insert into badge_orgs (org_id, state) select o.id, 'practice' from orgs o where exists (select 1 from users u where u.org_id = o.id);

-- When each badge first stood on this hub's list, so one added later is marked new.
create table badge_list (
  badge text primary key,
  at timestamptz not null default now()
);

-- What each person does and the team they do it in, as the catalog says, replaced whole on each fill.
create table person_roles (
  org_id text not null references orgs(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  role text,
  team text,
  primary key (org_id, user_id)
);

-- How far each talk with Sprout was read, and whether the turn it stands in answers its person.
create table badge_talks (
  conversation_id text primary key references sprout_conversation_rows(id) on delete cascade,
  seq bigint not null,
  mine boolean not null default true
);

-- Answers to the guide's questions: the page as it read then, so a page that changed asks again.
create table guide_answers (
  id bigint generated always as identity primary key,
  org_id text not null references orgs(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  guide text not null,
  page text not null,
  question text not null,
  page_hash text not null,
  is_right boolean not null,
  at timestamptz not null default now()
);
create index guide_answers_person on guide_answers (user_id, guide, page);

create table guide_quizzes (
  id text primary key,
  org_id text not null references orgs(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  guide text not null,
  -- The part or path it is on, or words, for the match game.
  quiz text not null,
  questions jsonb not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  right_n int,
  passed boolean
);
create index guide_quizzes_person on guide_quizzes (user_id, started_at desc);

-- Each person's own acts in the audit log, found without reading everyone's.
create index audit_person on audit (org_id, (split_part(who, ' ', 1)), at) where surface not in ('worker', 'system');
analyze audit;
