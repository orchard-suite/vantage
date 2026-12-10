-- The rail's places took new names (VAN-5044 point 6): the Desk became the
-- Inbox and the Floor became Agents. A choice a person or an organization
-- made about either keeps under its new name.
update person_prefs set name = 'rail.inbox' where name = 'rail.desk';
update person_prefs set name = 'rail.agents' where name = 'rail.floor';
update org_prefs set name = 'rail.inbox' where name = 'rail.desk';
update org_prefs set name = 'rail.agents' where name = 'rail.floor';
