-- Sprout's skills come from its person's packs, and from the spaces that
-- write their own (VAN-5042 point 16). The hub keeps no copy of the plugin
-- store (ORC-0080 point 3): what it read from one goes, with the setting
-- that named it and how its last read ended.
-- locks: sprout_skill_uses, sprout_skills, orgs
delete from sprout_skills where origin = 'marketplace' or kind <> 'skill';
alter table sprout_skills drop constraint sprout_skills_origin_check;
alter table sprout_skills add constraint sprout_skills_origin_check check (origin in ('estate', 'workspace'));
-- Every row is a skill now, and the hub no longer says so. The column goes a release after this one.
alter table sprout_skills alter column kind set default 'skill';
update orgs set settings = (settings - 'sprout.marketplace') #- '{sprout,skills,marketplace}'
  where settings ? 'sprout.marketplace' or settings #> '{sprout,skills,marketplace}' is not null;
-- Only one of the estate's own skills fills the chief of staff slot; without one, the skill Vantage ships does.
update orgs set settings = settings #- '{sprout,skills,chief}'
  where settings #>> '{sprout,skills,chief}' is not null and settings #>> '{sprout,skills,chief}' not like 'estate:%';
