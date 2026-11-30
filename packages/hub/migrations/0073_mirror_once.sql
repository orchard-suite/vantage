-- A copy is a mirror run once (VAN-3078): after its first full read the
-- hub cuts it over, and with 'archive' archives the workspace too
-- (VAN-3077). Null is a mirror that stays live until its owner cuts it.
alter table workspace_mirrors add column once text check (once in ('cut', 'archive'));
