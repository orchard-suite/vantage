-- A record never amends another (VAN-3087): a change to a decision is made in
-- place, and a record it only touches is related. Every amends link was folded
-- or moved to related before this ran; the column goes, so the path is gone.
alter table decisions drop column if exists amends;
