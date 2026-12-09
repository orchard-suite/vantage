-- Each Sprout turn's tool calls by tool name, and the ones that failed
-- (ORC-0071 point 12): {"<tool>": {"calls": n, "errors": n}}. Names and
-- counts only; no count reads a conversation.
alter table sprout_turns add column tool_names jsonb not null default '{}'::jsonb;
