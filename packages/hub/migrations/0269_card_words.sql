-- The reading a question asks of its person (VAN-0028): the words its
-- writer put on the card, kept with the row its asking writes, so the
-- telemetry reads the week's reading beside the week's questions. A
-- question asked before this has none.
alter table card_asks add column words integer;
