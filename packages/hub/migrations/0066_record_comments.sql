-- Records take comments, the same comments documents take (VAN-3022). A
-- comment is on a document or on a record, never both, and a reply names
-- the comment it answers.
alter table comments alter column document_id drop not null;
alter table comments add column decision_id text references decisions(id) on delete cascade;
alter table comments add column reply_to text references comments(id) on delete cascade;
alter table comments add constraint comments_subject check ((document_id is null) <> (decision_id is null));
create index comments_decision on comments (decision_id, created_at) where decision_id is not null;

alter table comment_mentions alter column document_id drop not null;
alter table comment_mentions add column decision_id text references decisions(id) on delete cascade;

-- Who made a record accepted and when (VAN-3022): the person whose write
-- or ruling moved it to Accepted, and the agent when one wrote it for them.
alter table decisions add column accepted_by text references users(id) on delete set null;
alter table decisions add column accepted_via text;
alter table decisions add column accepted_at timestamptz;

-- Records accepted before this release: the revision that last moved each
-- one to Accepted names who and when. A record proposed or declined now
-- has no acceptance that stands.
with runs as (
  select decision_id, author_user_id, created_at, snapshot->>'status' as status,
         lag(snapshot->>'status') over (partition by decision_id order by created_at, id) as before
    from decision_revisions
), starts as (
  select distinct on (decision_id) decision_id, author_user_id, created_at
    from runs
   where status = 'accepted' and (before is null or before <> 'accepted')
   order by decision_id, created_at desc
)
update decisions d set accepted_by = s.author_user_id, accepted_at = s.created_at
  from starts s
 where s.decision_id = d.id and d.status not in ('proposed', 'declined');
