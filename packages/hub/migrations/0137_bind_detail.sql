-- What a document reads of its sources (VAN-3123 point 7): the keys its boxes
-- bind, the sources an observe block draws whole, and the sources a deck's
-- data sets read. A source run redraws a document only when what it reads
-- moved; null until the document is saved or the binds are worked out again
-- at start, and a document with none redraws on any change, as before.
alter table documents add column bind_detail jsonb;
