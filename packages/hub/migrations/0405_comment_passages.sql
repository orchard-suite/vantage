-- A comment everyone reads sticks to its passage (VAN-3048): `anchor` keeps
-- the words, line, box, or slide it is on and what stood around it, and
-- `place` says whether the last save still held it: found, changed, or null
-- where the hub could not read the part. An agent's reply may carry an edit
-- the thing's owner accepts in one act, and a settled thread keeps a line on
-- what came of it.
-- locks: comments, users
alter table comments
  add column anchor jsonb,
  add column place text check (place in ('found', 'changed')),
  add column edit jsonb,
  add column edit_state text check (edit_state in ('open', 'accepted', 'declined')),
  add column edit_by text references users(id) on delete set null,
  add column edit_at timestamptz,
  add column settled text,
  add constraint comments_place_needs_anchor check (place is null or anchor is not null),
  add constraint comments_edit_has_state check ((edit is null) = (edit_state is null));

-- A comment on boxes follows its boxes the same way from its next save.
update comments set anchor = jsonb_build_object('kind', 'box', 'view', view_id, 'ids', to_jsonb(targets[1:50]), 'names', '[]'::jsonb)
 where cardinality(targets) > 0 and view_id is not null and reply_to is null;

analyze comments;
