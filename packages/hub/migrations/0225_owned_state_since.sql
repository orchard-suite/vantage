-- What shipped lately for a person is their items that entered a state
-- since an instant: this reads those, never every item they own.
create index item_rows_owned_state on item_rows (org_id, owner_id, state_since) where discarded is null and owner_kind = 'user';
