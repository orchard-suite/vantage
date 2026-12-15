-- A version keeps who ran its save and who it is credited to (VAN-3185).
-- author_user_id stays who ran it, for the audit log (VAN-3102);
-- credit_user_id is whose work it is, and every byline reads it.
alter table versions add column credit_user_id text references users(id) on delete set null;
update versions set credit_user_id = author_user_id;

-- Housekeeping the hub wrote itself on someone's work: links that follow a
-- move, a one-form split's edits, and a split of views. Each takes the
-- credit of the nearest version below it that is not housekeeping.
with recursive hk as (
  select id from versions
  where message like 'links follow a document that moved:%'
     or message like 'one form: %moved to documents of their own'
     or message like 'one form: links to %'
     or message like 'split: % moved to %'
), walk(start, node) as (
  select v.id, v.parent_id from versions v join hk on hk.id = v.id
  union all
  select w.start, p.parent_id from walk w join versions p on p.id = w.node where p.id in (select id from hk)
), found as (
  select w.start, v.author_user_id as credit
  from walk w join versions v on v.id = w.node
  where v.id not in (select id from hk)
)
update versions v set credit_user_id = found.credit from found where found.start = v.id;

-- A document a one-form split made is credited to the document it came
-- from, as that document stood before the split.
with roots as (
  select v.id, v.org_id, v.created_at, substring(v.message from ' of ([^ ]+)$') as source_slug
  from versions v where v.parent_id is null and v.message like 'one form: % of %'
), source as (
  select distinct on (r.id) r.id, p.credit_user_id as credit
  from roots r
  join versions s on s.org_id = r.org_id and s.message like 'one form: %moved to documents of their own'
    and s.created_at >= r.created_at and s.created_at < r.created_at + interval '10 minutes'
  join documents d on d.id = s.document_id and d.slug = r.source_slug
  join versions p on p.id = s.parent_id
  order by r.id, s.created_at
)
update versions v set credit_user_id = source.credit from source where source.id = v.id;
update documents d set created_by = v.credit_user_id
  from versions v
  where v.document_id = d.id and v.parent_id is null and v.message like 'one form: % of %' and v.credit_user_id is not null;

analyze versions;
