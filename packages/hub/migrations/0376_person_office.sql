-- Where each person works, as the catalog says, beside what they do and their team: what the cover of their profile shows (VAN-5102).
alter table person_roles add column office text;
