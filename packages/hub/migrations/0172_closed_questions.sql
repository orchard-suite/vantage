-- A closed item asks nobody anything (VAN-3137): the fold now closes an item's
-- open questions with it. Rows folded before that keep questions on done items;
-- this makes them what the fold gives today.
update item_rows set questions = '[]'::jsonb where class = 'done' and jsonb_array_length(questions) > 0;
