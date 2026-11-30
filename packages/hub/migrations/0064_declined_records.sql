-- A proposed record its decision makers turn down is declined (VAN-3069):
-- it keeps its body and its number, and sets no line in a standard.
alter table decisions drop constraint if exists decisions_status_check;
alter table decisions add constraint decisions_status_check check (status in ('proposed', 'accepted', 'declined', 'deprecated', 'superseded'));
