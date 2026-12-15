-- The model the estate names as its strongest (VAN-0015 point 6). An
-- install whose model is the word `strongest` runs on it, so a job that
-- looks at a program whole moves to the next strongest model when an
-- admin names one, with no change to any install.
alter table job_settings add column strongest text;
