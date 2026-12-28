-- locks: item_rows
-- Every save of an item writes each index of its table, so an index no
-- read uses is only a cost. No page reads by either of these since pages
-- read kept facts (VAN-3123): the queue reads an answer inside a wider
-- either-or, which the first cannot serve, and only a scheduled job's
-- check for changed work could use the second.
drop index if exists item_rows_answer;
drop index if exists item_rows_touched;
