-- Whose turn a session is on (VANW-1354): the agent's while it works a turn, its person's once the turn ended and it waits for them to write. The plugin's hooks say so as each turn starts and ends.
alter table runs add column turn text check (turn in ('agent', 'person'));
alter table runs add column turn_at timestamptz;
