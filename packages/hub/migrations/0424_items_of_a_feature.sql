-- An item's page lists the other work that names its feature, so an item is
-- found by any one of the features its label joins with commas.
create index item_rows_feature on item_rows using gin (string_to_array(replace(labels ->> 'feature', ' ', ''), ',')) where labels ? 'feature';
analyze item_rows;
