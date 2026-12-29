-- When a worker took a person to work their badges out (VAN-5102). Empty is
-- nobody. Two workers never do one person at once, a hub never opens its
-- badges while someone is still being read, and a person whose worker died
-- is taken again.
alter table badge_people add column taken_at timestamptz;
analyze badge_people;
