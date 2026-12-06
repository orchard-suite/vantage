-- The time zone of the device a message to Sprout was written on, as the
-- chat sends it. Sprout is told the day and time there with the message,
-- for a person whose preference says their times follow the device
-- (VAN-5031: knowing the day, the time, and the person).
alter table sprout_queue add column zone text;
