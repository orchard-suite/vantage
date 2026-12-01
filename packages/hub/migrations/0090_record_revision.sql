-- A pending revision of an accepted record (VAN-3087): a write its writer
-- may not make alone, kept beside the record under the same number until a
-- ruler accepts it in place or declines it. The record in force is the row.
alter table decisions add column revision jsonb;
