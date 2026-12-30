-- What a person wrote to an agent that stopped (VANW-7700): the wake that
-- carries their words keeps them as they wrote them, so the agent's panel
-- says what was sent until a turn runs, and news of other work never takes
-- the place of a person's words.
alter table wake_outcomes add column said text;
analyze wake_outcomes;
