-- The name a persona gives Sprout (VAN-5046): what the agent goes by in a
-- conversation on it. It is words like the persona's text, so each version
-- of the text keeps the name it had, and going back brings back both.
-- Empty is Sprout.
alter table sprout_layers add column called text not null default '';
alter table sprout_layers add constraint sprout_layers_called check (called = '' or persona is not null);
