-- A card that may repeat another weighs the newest open items of its
-- kind: this reads them in order, never every open item of the kind.
create index item_rows_kind_open on item_rows (kind_id, created_at desc) where discarded is null and class not in ('done', 'parked');
