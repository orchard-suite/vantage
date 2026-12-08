-- The files a person sent with a waiting message: each one's id, name,
-- type, and size, kept in the blob store under its conversation. Empty for
-- a message of words alone.
alter table sprout_queue add column attachments jsonb;
