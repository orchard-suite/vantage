-- A message in a person's mail or Teams, named as proof on an item (VAN-3207).
-- The hub reads it once, as the person, when the link is made, and keeps only
-- these facts: when it was sent, whether it went out or came in, its subject
-- or first words, the names it went between, and its link. Its target is the
-- link's kept form, mail:<id> or teams:<chat>/<message>.
create table message_proofs (
  org_id text not null,
  target text not null,
  user_id text not null,
  at timestamptz not null,
  dir text not null check (dir in ('out', 'in')),
  title text not null,
  who text[] not null default '{}',
  href text,
  read_at timestamptz not null default now(),
  primary key (org_id, target)
);
