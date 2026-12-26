-- Friction is kept on each item, not on the item at the top of its tree
-- (VAN-3180), so Orchestrate's List says the snags of one item and its map
-- adds up a tile's own. The rows kept on top items go, and the friction
-- pass keeps every day the map shows again from the events.
delete from top_days;
