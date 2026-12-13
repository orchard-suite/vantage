-- A run is named by what was asked, never by a harness's note (VAN-3169).
-- A title that is one bracketed line, whole or cut short, was such a note:
-- the run reads by its agent's name from here on.
update runs set title = null where title ~ '^\[[^]]*(]|…)$';
