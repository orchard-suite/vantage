-- A person's Sprout cards (VAN-5096) keep every version, as their standing
-- instructions and facts do; a version an agent wrote on the person's word,
-- in their conversation, says so.
-- locks: workspaces, users, orgs, sprout_conversation_rows, person_pref_versions, ai_asks, notifications
alter table person_pref_versions drop constraint person_pref_versions_name_check;
alter table person_pref_versions add constraint person_pref_versions_name_check check (name in ('sprout.instructions', 'person.facts', 'sprout.cards'));
alter table person_pref_versions drop constraint person_pref_versions_via_check;
alter table person_pref_versions add constraint person_pref_versions_via_check check (via in ('save', 'import', 'restore', 'clear', 'agent'));

alter table ai_asks drop constraint ai_asks_ask_check;
alter table ai_asks add constraint ai_asks_ask_check check (ask in ('reword', 'title', 'summary', 'desk', 'explain', 'standing', 'review', 'voice'));

-- A study tells its owner when it has something to show.
alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check check (kind in (
  'drift', 'review', 'publication-failed', 'mention',
  'assigned', 'delegated', 'waiting', 'question', 'answered', 'due-soon', 'overdue', 'lapsed', 'refused', 'insight', 'status', 'proof',
  'bundle', 'bundle-ask', 'job', 'request', 'token', 'tools', 'voice'
));

-- A writing voice (VAN-5097), every version of it. It is a person's, a
-- space's, or, naming neither, the organization's. The newest version is
-- the one in force.
create table voices (
  id text primary key,
  org_id text not null references orgs(id) on delete cascade,
  user_id text references users(id) on delete cascade,
  workspace_id text references workspaces(id) on delete cascade,
  version integer not null,
  body jsonb not null,
  via text not null check (via in ('save', 'import', 'restore', 'suggestion', 'draft')),
  author text references users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (user_id is null or workspace_id is null)
);
create unique index voices_version on voices (org_id, coalesce(user_id, ''), coalesce(workspace_id, ''), version);
create index voices_user on voices (user_id) where user_id is not null;
create index voices_workspace on voices (workspace_id) where workspace_id is not null;

-- What the helper, or an agent, would change in a voice: nothing changes
-- until its owner takes it, and one they refused is kept with what they
-- said, so it is not suggested again. `evidence` holds counts and links,
-- never a message.
create table voice_suggestions (
  id text primary key,
  org_id text not null references orgs(id) on delete cascade,
  user_id text references users(id) on delete cascade,
  workspace_id text references workspaces(id) on delete cascade,
  kind text not null check (kind in ('change', 'shift', 'human', 'place', 'pick')),
  section text not null,
  body jsonb not null,
  evidence jsonb not null default '{}'::jsonb,
  source text not null check (source in ('study', 'edits', 'agent')),
  state text not null default 'open' check (state in ('open', 'taken', 'refused')),
  said text,
  created_at timestamptz not null default clock_timestamp(),
  settled_at timestamptz,
  settled_by text references users(id) on delete set null,
  check (user_id is null or workspace_id is null)
);
create index voice_suggestions_owner on voice_suggestions (org_id, coalesce(user_id, ''), coalesce(workspace_id, ''), state);

-- A study of how a person writes, or a team publishes: asked for once by
-- its owner, worked in the background, and kept as what it found: counts,
-- never a message. A `learn` row is a day's look at how a person changed
-- the drafts Sprout wrote them, one a day; `used` says it had enough to
-- learn from, and the next look starts there.
create table voice_studies (
  id text primary key,
  org_id text not null references orgs(id) on delete cascade,
  user_id text references users(id) on delete cascade,
  workspace_id text references workspaces(id) on delete cascade,
  asked_by text references users(id) on delete set null,
  kind text not null default 'study' check (kind in ('study', 'learn')),
  day date,
  used boolean not null default false,
  state text not null default 'waiting' check (state in ('waiting', 'working', 'done', 'failed')),
  progress text,
  found jsonb,
  error text,
  created_at timestamptz not null default now(),
  -- When the copy that works it last said so: one gone quiet is taken up again.
  touched_at timestamptz,
  tries integer not null default 0,
  ended_at timestamptz,
  check (user_id is null or workspace_id is null),
  check (kind = 'study' or (user_id is not null and day is not null))
);
create unique index voice_studies_learn on voice_studies (user_id, day) where kind = 'learn';
create unique index voice_studies_one on voice_studies (org_id, coalesce(user_id, ''), coalesce(workspace_id, '')) where kind = 'study' and state in ('waiting', 'working');
create index voice_studies_open on voice_studies (created_at) where state in ('waiting', 'working');
create index voice_studies_owner on voice_studies (org_id, coalesce(user_id, ''), coalesce(workspace_id, ''), created_at desc);

-- Which voice an agent read before it wrote for its person in a
-- conversation, so the draft that waits for their Send says so.
create table voice_uses (
  id text primary key,
  conversation_id text not null references sprout_conversation_rows(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  readers text[] not null,
  body jsonb not null,
  created_at timestamptz not null default now()
);
create index voice_uses_conversation on voice_uses (conversation_id, created_at desc);
