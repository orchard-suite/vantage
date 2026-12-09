-- Small asks on a page (VAN-5042 point 12): a reworded passage, a title, a
-- short summary, each one plain model call with no session and no tools.
-- Each keeps who asked, the model, its tokens, and its cost, and counts in
-- the organization's use and limits like every other use (VAN-2011).
create table ai_asks (
  id text primary key,
  org_id text not null references orgs(id),
  user_id text not null references users(id),
  model text not null,
  ask text not null check (ask in ('reword', 'title', 'summary')),
  input_tokens integer not null default 0,
  output_tokens integer not null default 0,
  cache_read_tokens integer not null default 0,
  cache_write_tokens integer not null default 0,
  cost_usd numeric(12, 6) not null default 0,
  created_at timestamptz not null default now()
);
create index ai_asks_usage on ai_asks (org_id, user_id, created_at);

create or replace view ai_use as
  select org_id, requested_by as user_id, model, kind, state = 'accepted' as accepted,
         input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, created_at, cost_usd
    from revisions
  union all
  select org_id, user_id, model, 'sprout', false,
         input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, created_at, cost_usd
    from sprout_turns
  union all
  select org_id, user_id, model, 'ask', false,
         input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, created_at, cost_usd
    from ai_asks;
