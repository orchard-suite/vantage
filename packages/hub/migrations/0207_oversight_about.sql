-- An admin's look at a person names that person (VAN-2036 point 6), so no
-- audit read shows it to them. The rows written before name them here.
update audit set details = details || jsonb_build_object('about', substring(target from 6))
 where what = 'view_as.start' and target like 'user:%' and not details ? 'about';

update audit a set details = a.details || jsonb_build_object('about', w.owner_user_id)
  from workspaces w
 where a.what = 'restricted.read' and a.target = 'workspace:' || w.id and w.owner_user_id is not null and not a.details ? 'about';
