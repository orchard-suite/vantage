-- The columns only the copied plugin store used go, a release after the hub
-- stopped using them: a row's kind, the scripts it could not run, and why it
-- was refused. Dropping kind takes the key and the index that hold it.
-- locks: sprout_skills
alter table sprout_skills drop column kind, drop column scripts, drop column refused;
alter table sprout_skills add unique (org_id, namespace, name, version);
create unique index sprout_skills_live on sprout_skills (org_id, namespace, name) where state = 'live';
