-- A ruling used to copy its person's words into the history line every
-- reader sees, beside keeping them in `said`. What a person said is read
-- word for word only by the people who decided the record (VAN-0030), so
-- each history line that holds a line of its record's `said` says so in
-- place of the words. A choice picked on a card keeps its label and drops
-- the words typed after it.
do $$
declare n int;
begin
  loop
    with hit as (
      select distinct on (r.id) r.id, s.line,
             case when s.line like 'Asked: %Answered: %' then substring(s.line from 'Answered: (.*)$') end as tail
        from decision_revisions r
        join decisions d on d.id = r.decision_id
        cross join lateral jsonb_array_elements_text(d.said) s(line)
       where length(s.line) >= 20
         and (strpos(r.message, s.line) > 0
              or (s.line like 'Asked: %Answered: %' and strpos(r.message, substring(s.line from 'Answered: (.*)$')) > 0
                  and substring(s.line from 'Answered: (.*)$') <> split_part(substring(s.line from 'Answered: (.*)$'), '.', 1) || '.'))
    )
    update decision_revisions r
       set message = case when strpos(r.message, h.line) > 0 then replace(r.message, h.line, 'on its person''s word')
                          else replace(r.message, h.tail, split_part(h.tail, '.', 1) || '.') end
      from hit h where r.id = h.id;
    get diagnostics n = row_count;
    exit when n = 0;
  end loop;
end $$;
