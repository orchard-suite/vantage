/**
 * What people did, read from the work itself (VAN-5102). Each deed here is
 * a fact about one item: who made it, who finished it, what it waited on.
 * One statement works them out, for a few items or for all, so the fold
 * that follows the feed and the rebuild that reads the past always agree.
 *
 * Whose deed it is. An act counts for a person when they did it, or an
 * agent of theirs did it in work they started (OWN). A job, a routine, a
 * mirror, and an import do nothing in anyone's name, however the row names
 * them. A few deeds count only by the person's own hand (HAND), which is
 * an act on the hub's own pages with no agent in it: an actor that is a
 * person is not enough, since a worker writes in a person's name too.
 */

/** One deed: whose, which, what about, and when. `item` is the item it was read from, so a change to that item reads it again. */
interface Rule {
  readonly deed: string;
  /** Answers uid, thing, item, and at, and until for one that lasted, from `s` (the item, its kind's base) and `ev` (its events). */
  readonly sql: string;
}

const PROVEN = "(s.grade in ('proven', 'approved') or exists (select 1 from ev t where t.item_id = s.id and t.type = 'ticked'))";
/** Work, not the hub's own notes and lists. */
const REAL = "s.base not in ('insight', 'order', 'plan', 'proposal')";
/** Made here by someone, never by a mirror or an import. */
const MADE = "exists (select 1 from ev c where c.item_id = s.id and c.type = 'created' and c.own)";
const DONE = "s.class = 'done'";
/** A request someone made, by any door: the hub, an agent, mail, another product. */
const FILED = "s.base = 'request' and exists (select 1 from ev c where c.item_id = s.id and c.type = 'created' and c.actor_kind in ('person', 'agent', 'token', 'app'))";
/** A request of someone other than whoever did this to it. */
const THEIRS = "s.base = 'request' and s.asker_id is not null and s.asker_id <> e.actor_id";
/** A request whose asker did this to it. */
const MINE = "s.base = 'request' and s.asker_id = e.actor_id";
const ANSWERS = "e.data->>'to' in ('accepted', 'declined', 'resolved', 'duplicate')";

/** Each act of one kind on the item, with more to say about it. */
const act = (deed: string, type: string, where: string, o: { readonly who?: 'own' | 'hand'; readonly at?: string; readonly thing?: string; readonly join?: string } = {}): Rule => ({
  deed,
  sql: `select e.actor_id as uid, ${o.thing ?? 's.id'} as thing, s.id as item, ${o.at ?? 'e.at'} as at from ev e join s on s.id = e.item_id ${o.join ?? ''} where e.type = '${type}' and e.${o.who ?? 'own'} and ${where}`,
});
/** Something true of the item, for the person who owns it. */
const owned = (deed: string, where: string, o: { readonly at?: string; readonly thing?: string; readonly join?: string } = {}): Rule => ({
  deed,
  sql: `select s.owner_id as uid, ${o.thing ?? 's.id'} as thing, s.id as item, ${o.at ?? 's.state_since'} as at from s ${o.join ?? ''} where s.owner_kind = 'user' and s.owner_id is not null and ${where}`,
});

/** A go names whoever gave it, whichever hand wrote it down. */
const gone = (deed: string, where: string): Rule => ({ deed, sql: `select e.data->>'by' as uid, s.id as thing, s.id as item, e.at from ev e join s on s.id = e.item_id where e.type = 'go' and ${where}` });

/** A go given from a person's chief of staff: `e` is the go. */
const CHIEF = "join sprout_conversations c on 'sprout:' || c.id = e.data->>'from' and c.day is not null and c.job_run is null";
const TARGET = "join item_rows t on t.id = e.data->>'target' join item_kinds tk on tk.id = t.kind_id";
/** A number a label holds, as text; empty when it has none. */
const set = (label: string): string => `coalesce(s.labels->>'${label}', '') <> ''`;
/** A plan with work in it: an empty one never counts. */
const HOLDS_WORK = 'exists (select 1 from item_rows w where w.plan_id = s.id and w.discarded is null)';
/** It went to another space, not to another list of the same one. */
const ELSEWHERE = "exists (select 1 from item_kinds k where k.id = e.data->>'from' and k.workspace_id <> e.data->>'workspaceId')";
const PARTS = "(select count(*) from item_rows w where w.parent_id = s.id and w.discarded is null)";

export const ITEM_RULES: readonly Rule[] = [
  // Track work.
  act('made', 'created', `${REAL} and ${DONE}`, { at: 'greatest(e.at, s.state_since)' }),
  owned('proven', `${DONE} and ${REAL} and ${MADE} and ${PROVEN}`),
  owned('space', `${DONE} and ${REAL} and ${PROVEN}`, { thing: 's.workspace_id' }),
  owned('epic', `${DONE} and s.base = 'roadmap-item' and ${PARTS} >= 2 and not exists (select 1 from item_rows w where w.parent_id = s.id and w.discarded is null and w.class not in ('done', 'parked'))`),
  owned('crew', `${DONE} and ${PROVEN} and p.class = 'done' and pk.definition->>'base' = 'roadmap-item' and p.owner_id is distinct from s.owner_id`, { thing: 'p.id', join: 'join item_rows p on p.id = s.parent_id join item_kinds pk on pk.id = p.kind_id', at: 'greatest(s.state_since, p.state_since)' }),
  act('asked-well', 'asked', "exists (select 1 from ev a where a.item_id = s.id and a.type = 'answered' and a.data->>'asked' = e.data->>'id') and not exists (select 1 from ev b where b.item_id = s.id and b.type = 'reworded' and b.data->>'asked' = e.data->>'id')", { who: 'hand', thing: "s.id || ':' || (e.data->>'id')" }),
  act('sent-back', 'moved', `e.data->>'from' in ('review', 'verifying', 'done', 'shipped', 'reported') and e.data->>'class' <> 'done' and coalesce(e.data->>'note', '') <> '' and ${DONE}`, { who: 'hand', at: 's.state_since' }),
  act('shown', 'showcased', "e.data->>'verdict' = 'made'"),
  act('repeat', 'linked', "e.data->>'rel' = 'duplicates' and (s.state = 'duplicate' or s.class = 'parked' or t.state = 'duplicate' or t.class = 'parked')", { join: TARGET }),
  owned('full-circle', `${DONE} and (select count(distinct c.type) from ev c where c.item_id = s.id and c.type in ('aligned', 'claimed', 'ticked', 'showcased')) = 4`),
  act('round-number', 'created', `s.number > 0 and s.number % 1000 = 0 and ${DONE}`, { at: 's.state_since' }),
  owned('second-wind', `${DONE} and exists (select 1 from ev a join ev b on b.item_id = a.item_id and b.type = 'moved' and b.position > a.position and b.at >= a.at + interval '90 days' and b.data->>'from' = a.data->>'to' where a.item_id = s.id and a.type = 'moved' and a.data->>'class' = 'parked')`),
  // Plan and run a program.
  act('sent', 'claimed', `${DONE} and ${PROVEN} and ${REAL}`, { at: 's.state_since' }),
  owned('plan-done', `${DONE} and s.base = 'plan' and ${MADE} and ${HOLDS_WORK}`),
  act('cleared', 'linked', `e.data->>'rel' = 'waits-on' and ${DONE} and t.class = 'done' and t.state_since <= s.state_since`, { join: TARGET, at: 's.state_since' }),
  act('checked-in', 'checkpoint', "e.data ? 'sent'", { thing: "s.id || ':' || (e.data->>'occurrence')" }),
  act('checked-in', 'measured', 'true', { thing: "s.id || ':' || e.at::date::text" }),
  act('answered-request', 'moved', "s.base = 'request' and e.data->>'to' in ('accepted', 'declined', 'resolved', 'duplicate') and s.asker_id is distinct from e.actor_id"),
  // Service desk: the team that answers.
  act('person-answered', 'moved', `${THEIRS} and ${ANSWERS}`, { thing: 's.asker_id' }),
  act('type-answered', 'moved', `${THEIRS} and ${ANSWERS} and ${set('type')}`, { thing: "s.labels->>'type'" }),
  act('wrote-to-asker', 'noted', `${THEIRS} and e.data->>'audience' = 'public'`),
  owned('case-closed', `s.state = 'resolved' and s.asker_id is not null and s.asker_id <> s.owner_id and ${FILED}`),
  act('sent-on', 'rekinded', `${THEIRS} and s.state in ('accepted', 'declined', 'resolved', 'duplicate') and ${ELSEWHERE}`, { at: 's.state_since' }),
  act('ask-to-done', 'moved', `${THEIRS} and e.data->>'to' = 'accepted' and s.state = 'resolved'`, { at: 's.state_since' }),
  act('filed-for', 'created', `${THEIRS} and s.state = 'resolved'`, { at: 's.state_since' }),
  act('made-right', 'moved', `${THEIRS} and e.data->>'to' in ('accepted', 'resolved') and s.state = 'resolved' and exists (select 1 from ev b where b.item_id = s.id and b.type = 'moved' and b.actor_id = s.asker_id and b.data->>'from' in ('resolved', 'declined') and b.data->>'to' = 'new' and b.position < e.position)`, { at: 's.state_since' }),
  // Service desk: whoever asks.
  act('joined-request', 'joined', "s.base = 'request' and not e.data ? 'how' and e.data->>'userId' = e.actor_id"),
  act('answered-team', 'answered', MINE, { thing: "s.id || ':' || (e.data->>'asked')" }),
  act('hunch', 'linked', `tk.definition->>'base' = 'insight' and ${DONE}`, { join: TARGET, at: 's.state_since' }),
  { deed: 'idea', sql: `select s.asker_id as uid, s.id as thing, s.id as item, s.state_since as at from s where s.base = 'request' and s.state = 'resolved' and s.asker_id is not null and ${FILED}` },
  owned('long-view', `${DONE} and s.base = 'roadmap-item' and exists (select 1 from item_rows w join item_events x on x.item_id = w.id and x.type = 'planned' where w.parent_id = s.id and x.data->'plan' <> 'null'::jsonb) and ${PARTS} >= 2`),
  owned('handed-out', `${DONE} and s.base = 'roadmap-item' and (exists (select 1 from ev e ${CHIEF} where e.item_id = s.id and e.type = 'go') or exists (select 1 from runs r where r.org_id = s.org_id and r.user_id = s.owner_id and r.handout is not null and (r.handout::text like '%' || s.id || '%' or r.handout::text like '%"' || s.key || '"%')))`),
  act('passed-on', 'assigned', `e.data->'owner'->>'id' <> e.actor_id and s.owner_id = e.data->'owner'->>'id' and ${DONE}`, { at: 's.state_since' }),
  // For what is worked out from the time a run took: how many flew at once, and what finished at night (records.ts, nights.ts).
  { deed: 'flight', sql: `select x.uid, x.run as thing, s.id as item, x.at, x.until from s join (select e.item_id, e.run, min(e.actor_id) as uid, min(e.at) as at, max(e.at) as until from ev e where e.run is not null and e.own group by 1, 2 having bool_or(e.type = 'claimed')) x on x.item_id = s.id where ${DONE} and ${PROVEN}` },
  { deed: 'shift', sql: `select s.owner_id as uid, s.id as thing, s.id as item, (select max(c.at) from ev c where c.item_id = s.id and c.type = 'claimed' and c.run is not null and c.at <= s.state_since) as at, s.state_since as until from s where s.owner_kind = 'user' and ${DONE} and ${PROVEN} and ${REAL}` },
  // Your day.
  act('unstuck', 'answered', `${DONE} and ${PROVEN}`, { who: 'hand', at: 's.state_since' }),
  act('answered', 'answered', 'true', { who: 'hand', thing: "s.id || ':' || (e.data->>'asked')" }),
  // Decide: the work that builds a decision, for each person the record names and quotes.
  {
    deed: 'made-real',
    sql: `select u.id as uid, d.id as thing, s.id as item, s.state_since as at from s join item_links l on l.item_id = s.id and l.rel = 'decision' join decisions d on d.id = l.target join lateral jsonb_array_elements_text(d.deciders) w on true join users u on u.org_id = s.org_id and lower(u.email) = lower(w)
      where d.status = 'accepted' and jsonb_array_length(coalesce(d.said, '[]')) > 0 and ${DONE} and ${PROVEN}`,
  },
  // Firsts: plan it and run it.
  act('say-the-plan', 'created', `s.base = 'plan' and e.agent_id is not null and ${HOLDS_WORK}`),
  act('head-start', 'created', `s.base = 'plan' and (${set('from')} or (e.hand and (select count(*) from item_rows w where w.plan_id = s.id and w.discarded is null) >= 2)) and ${HOLDS_WORK}`),
  { deed: 'fresh-eyes', sql: `select e.actor_id as uid, s.id as thing, s.id as item, e.at from ev e join s on s.id = e.item_id where s.base = 'plan' and e.type = 'changed' and e.proposal is not null and e.data->'labels' ? 'checked' and e.actor_kind = 'person' and exists (select 1 from item_rows w join item_events x on x.item_id = w.id where w.plan_id = s.id and x.proposal = e.proposal)` },
  act('green-light', 'moved', `s.base = 'plan' and e.data->>'to' = 'running' and ${HOLDS_WORK}`, { who: 'hand' }),
  ...(['created', 'changed'] as const).map((t) => act('save-the-dates', t, `s.base = 'plan' and (e.data->'labels' ? 'start' or e.data->'labels' ? 'end') and ${set('start')} and ${set('end')} and ${HOLDS_WORK}`)),
  ...(['created', 'changed'] as const).map((t) => act('on-repeat', t, `s.base = 'plan' and coalesce(e.data->'labels'->>'cadence', '') <> '' and ${HOLDS_WORK}`)),
  gone('all-aboard', "s.base = 'roadmap-item' and (s.began is not null or s.class in ('in-progress', 'done'))"),
  act('bite-size', 'linked', "e.data->>'rel' = 'part-of' and tk.definition->>'base' <> 'plan'", { join: TARGET, thing: 't.id' }),
  { deed: 'bite-size', sql: `select e.actor_id as uid, e.data->>'from' as thing, s.id as item, e.at from ev e join s on s.id = e.item_id where e.type = 'split' and e.own` },
  act('after-you', 'linked', "e.data->>'rel' = 'waits-on'", { join: TARGET }),
  act('first-in-line', 'linked', "e.data->>'rel' = 'waits-on' and tk.definition->>'base' = 'roadmap-item' and s.parent_id is not null and s.parent_id <> t.id", { join: TARGET, thing: 't.id', who: 'hand' }),
  act('big-day', 'linked', "e.data->>'rel' = 'toward' and tk.definition->>'base' = 'milestone'", { join: TARGET, thing: 't.id' }),
  act('once-more', 'linked', `e.data->>'rel' = 'came-from' and s.base = 'roadmap-item' and t.class = 'done' and tk.definition->>'base' = 'roadmap-item' and ${PARTS} >= 1`, { join: TARGET }),
  gone('right-for-the-job', "coalesce(e.data->>'seat', '') <> ''"),
  act('shape-first', 'noted', "e.data->>'to' = 'next' and e.data->>'text' like 'Shape this:%'", { who: 'hand' }),
  // Firsts: meet your chief of staff.
  { deed: 'say-the-word', sql: `select c.user_id as uid, s.id as thing, s.id as item, e.at from ev e join s on s.id = e.item_id ${CHIEF} where e.type = 'go' and s.began is not null` },
  { deed: 'two-birds', sql: `select c.user_id as uid, c.id as thing, s.id as item, e.at from ev e join s on s.id = e.item_id ${CHIEF} where e.type = 'go' and exists (select 1 from actor_events x join item_events o on o.position = x.position where x.org_id = s.org_id and x.actor_id = e.actor_id and x.type = 'go' and x.at between e.at - interval '1 minute' and e.at + interval '1 minute' and o.item_id <> s.id and o.data->>'from' = e.data->>'from')` },
  { deed: 'call-me-back', sql: `select c.user_id as uid, s.id as thing, s.id as item, w.at from ev e join s on s.id = e.item_id ${CHIEF} join ev w on w.item_id = s.id and w.type = 'told' and w.position > e.position and not w.data ? 'quiet' where e.type = 'go' and ${DONE}` },
  { deed: 'pass-it-on', sql: `select c.user_id as uid, s.id as thing, s.id as item, e.at from ev e join s on s.id = e.item_id join sprout_conversations c on e.run = 'agent:' || e.agent_id || ':' || c.id and c.day is not null and c.job_run is null where e.type = 'noted' and coalesce(e.data->>'to', '') <> ''` },
  act('ready-to-sign', 'moved', `s.base = 'plan' and e.data->>'to' = 'running' and e.proposal is not null and ${HOLDS_WORK}`, { who: 'hand' }),
  { deed: 'catch-that', sql: `select c.user_id as uid, s.id as thing, s.id as item, e.at from ev e join s on s.id = e.item_id join sprout_conversations c on e.run = 'agent:' || e.agent_id || ':' || c.id and c.day is not null and c.job_run is null where e.type = 'created' and ${REAL}` },
  // Firsts: every day, and meet Sprout.
  act('steered', 'noted', "coalesce(e.data->>'to', '') not in ('', 'next')", { who: 'hand' }),
  act('aim-high', 'created', `s.base = 'goal' and ${set('target')}`),
  // Firsts: at the service desk.
  act('asked-team', 'created', MINE),
  act('asked-by-agent', 'created', `${MINE} and e.agent_id is not null`),
  { deed: 'asked-by-mail', sql: `select s.asker_id as uid, s.id as thing, s.id as item, e.at from ev e join s on s.id = e.item_id where s.base = 'request' and e.type = 'created' and e.data->'came'->>'way' = 'mail'` },
  act('added-person', 'joined', "s.base = 'request' and e.data->>'how' = 'added' and e.data->>'userId' <> e.actor_id"),
  act('said-more', 'noted', `${MINE} and e.data->>'audience' = 'public'`),
  act('answered-back', 'moved', `${MINE} and e.data->>'from' in ('resolved', 'declined') and e.data->>'to' = 'new'`),
  act('withdrew', 'moved', `${MINE} and e.data->>'to' = 'withdrawn'`),
  act('sent-along', 'rekinded', `${THEIRS} and ${ELSEWHERE}`),
  act('team-note', 'noted', `${THEIRS} and not e.data ? 'audience' and coalesce(e.data->>'to', '') = ''`),
  act('signed-off', 'answered', "s.base = 'request' and exists (select 1 from ev q where q.item_id = s.id and q.type = 'asked' and q.data->>'id' = e.data->>'asked' and q.data ? 'approval')", { who: 'hand' }),
  act('job-did-it', 'linked', "s.base = 'request' and e.data->>'rel' = 'proof' and e.data->>'target' like 'run:%'"),
  act('pull-together', 'linked', "tk.definition->>'base' = 'goal' and s.base <> 'goal'", { join: TARGET }),
];

/** The kinds of event the rules read; the rest of the log is never fetched. */
const TYPES = [...new Set(ITEM_RULES.flatMap((r) => [...r.sql.matchAll(/type (?:=|in) \(?((?:'[a-z-]+'(?:, )?)+)/g)].flatMap((m) => [...m[1]!.matchAll(/'([a-z-]+)'/g)].map((x) => x[1]!))))].filter((t) => t !== 'planned');

/**
 * Every deed of the items in `$1`: uid, deed, thing, item, and the moment.
 * `s` is an item with its kind's base; `ev` its events, with whose act each
 * was. Read whole for the few items of a stretch, or a batch of a rebuild.
 */
export const ITEM_DEEDS = `
  with s as materialized (
    select i.id, i.org_id, i.workspace_id, i.key, i.number, i.state, i.class, i.state_since, i.began, i.grade, i.owner_kind, i.owner_id, i.asker_id, i.parent_id, i.labels, coalesce(k.definition->>'base', '') as base
      from item_rows i join item_kinds k on k.id = i.kind_id where i.id = any($1::text[]) and i.discarded is null),
  ev as materialized (
    select e.position, e.item_id, e.type, e.actor_id, e.actor_kind, e.at, e.data, e.agent_id, e.run, e.proposal,
      (e.actor_kind = 'person' and e.surface = 'browser' and e.agent_id is null) as hand,
      (e.actor_id is not null and e.actor_kind in ('person', 'agent', 'token') and e.surface not in ('worker', 'system') and not exists (select 1 from runs r where r.org_id = e.org_id and r.id = e.run and r.background is not null)) as own
      from item_events e where e.item_id = any($1::text[]) and e.type in (${TYPES.map((t) => `'${t}'`).join(', ')}))
  select uid, deed, thing, item, min(at) as at, max(until) as until from (
    ${ITEM_RULES.map((r) => `select uid, '${r.deed}' as deed, thing, item, at, ${r.sql.includes(' until') ? 'until' : 'null::timestamptz as until'} from (${r.sql}) x`).join('\n    union all\n    ')}
  ) d where uid is not null and thing is not null and at is not null group by uid, deed, thing, item`;
