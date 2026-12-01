-- Every done item carries an evidence grade (VAN-3079): proven, approved,
-- or attested, from the move that made it done. Items already done take
-- theirs at startup, folded from their own log, so a rebuild agrees.
alter table items add column grade text check (grade in ('proven', 'approved', 'attested'));
