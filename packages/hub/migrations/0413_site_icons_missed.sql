-- A site whose first page never answered was kept as one with no icon,
-- though its icon was there to have (VANW-7884). Each site kept with none
-- is asked for again the next time something names it.
update sprout_site_icons set fetched_at = '-infinity' where type is null;
