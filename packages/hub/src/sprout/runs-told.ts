/**
 * The runs a person's message carries to Sprout (ORC-0069 point 7): each
 * one this chat started that is still open, and each run of theirs that
 * started, ended, got in line, or began to wait on them since their last
 * message here. So "how is that going" is answered with no search, and
 * Sprout never speaks first. Every line is worked out from the item and its
 * run as the message goes, so none is ever old and nothing is kept. A
 * message the hub sent carries none: a wake has its own news.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { personPrincipal } from '../models/desk.ts';
import { linksFor } from '../text/links.ts';
import { criteriaOf } from '../tracking/criteria.ts';
import { stateWords } from '../tracking/event-text.ts';
import { GO_OPEN } from '../tracking/go.ts';
import { questionFor } from '../tracking/questions.ts';
import type { ItemState } from '../tracking/state.ts';
import { statesByIds } from '../tracking/store.ts';
import { onItems, type OnItem } from './on-item.ts';
import { runsWait, type RunWaits } from './run-waits.ts';

/** The most runs one message names; the rest are counted. */
const MOST = 8;
/** How far back a message looks: a chat its person comes back to tells what is new, never a month of it. */
const LOOK_DAYS = 7;
const WORDS_MAX = 160;

const clip = (text: string): string => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > WORDS_MAX ? `${line.slice(0, WORDS_MAX - 1).trimEnd()}…` : line;
};

interface Picked {
  readonly id: string;
  readonly key: string;
  readonly here: boolean;
  readonly n: number;
}

/** The items whose runs this message tells of, this chat's own first, then the newest to move. */
const PICKED = `
  with said as (select created_at, scheduled from sprout_queue where id = $4),
  since as (
    select greatest(coalesce((select max(q.created_at) from sprout_queue q where q.conversation_id = $1 and q.id <> $4 and not q.scheduled and q.state <> 'dropped' and q.created_at <= said.created_at), now() - interval '1 day'), now() - interval '${LOOK_DAYS} days') as at
      from said where not said.scheduled),
  runs as (
    select o.item_id, true as here, null::timestamptz as moved from sprout_offers o where o.conversation_id = $1 and o.item_id is not null
    union all
    select c.item_id, false, greatest(c.created_at, c.state_at, c.ended_at) from since, sprout_conversations c
     where c.user_id = $3 and c.org_id = $2 and c.updated_at > since.at and c.works = 'start' and c.job_run is null and c.item_id is not null
    union all
    select g.id, false, (g.go ->> 'at')::timestamptz from item_rows g where g.org_id = $2 and g.discarded is null and ${GO_OPEN} and g.go ->> 'by' = $3
    union all
    select i.id, false, (select max((q ->> 'at')::timestamptz) from jsonb_array_elements(i.questions) q) from item_rows i
     where i.org_id = $2 and i.discarded is null and i.questions <> '[]'::jsonb and exists (select 1 from sprout_conversations c where c.item_id = i.id and c.user_id = $3 and c.works = 'start' and c.job_run is null)
    union all
    select i.id, false, i.state_since from since, item_rows i
     where i.org_id = $2 and i.discarded is null and i.state_since > since.at and i.class = 'done' and exists (select 1 from sprout_conversations c where c.item_id = i.id and c.user_id = $3 and c.works = 'start' and c.job_run is null))
  select i.id, i.key, bool_or(r.here) as here, count(*) over ()::int as n
    from since, runs r join item_rows i on i.id = r.item_id and i.discarded is null
   group by i.id, i.key, i.class, since.at
  having (bool_or(r.here) and i.class not in ('done', 'parked')) or max(r.moved) > since.at
   order by bool_or(r.here) desc, max(r.moved) desc nulls last, i.key
   limit ${MOST}`;

/** Where one run stands now, in a few words. */
function stands(s: ItemState, on: OnItem | undefined, waits: RunWaits | undefined, me: { readonly userId: string; readonly teamIds: readonly string[] }, clock: (at: string) => string): string {
  const send = waits?.sends.length ? `it waits for the person's Send of ${waits.sends.map((x) => `"${clip(x.body.title)}"`).join(', ')}` : undefined;
  if (s.class === 'done' || s.class === 'parked') return [`${s.class === 'done' ? 'finished' : 'put aside'} (${stateWords(s.state)}) ${clock(s.stateSince)}`, send].filter(Boolean).join('; ');
  const q = questionFor(s, me);
  if (q) return `${q.step ? 'it waits on a step only the person can do' : 'it waits on the person to answer'}: "${clip(q.header ?? q.text)}", since ${clock(q.at)}`;
  if (send) return send;
  const ask = waits?.ask?.body;
  if (ask) return ask.kind === 'question' ? `it waits on the person to answer: "${clip(ask.questions[0]?.question ?? '')}"` : ask.kind === 'plan' ? "it waits on the person's yes to its plan" : `it waits on the person to type a secret: "${clip(ask.label)}"`;
  if (on?.line) return 'in line: the person has as many chats and runs open as they may, and it goes on when one rests';
  const live = s.live && s.live.outcome === null ? s.live : undefined;
  if (on?.state === 'working' || live) return `at work since ${clock(on?.since ?? live!.startedAt)}${live?.step ? `, on "${clip(live.step)}"` : ''}`;
  if (on?.state === 'waiting') return 'it waits on the person in its own conversation';
  if (s.go?.paused) return 'paused by the person: it goes on when they start it again';
  if (on) return `stopped${on.ended ? ` ${clock(on.ended)}` : ''} and not done: nothing works it now`;
  return s.go ? 'in line to start' : 'not started: nothing works it now';
}

/** What Sprout reads of the person's runs with this message; nothing when none moved and this chat started none that is open. */
export async function runsTold(ctx: AppContext, tx: Db, at: { readonly id: string; readonly org_id: string; readonly user_id: string }, message: string, zone: string): Promise<string | undefined> {
  const rows = await tx.query<Picked>(PICKED, [at.id, at.org_id, at.user_id, message]);
  if (!rows.length) return undefined;
  const p = await personPrincipal(tx, at.user_id);
  if (!p) return undefined;
  // A run on work its person may no longer open is theirs no more.
  const links = await linksFor({ ...ctx, db: tx, dbRead: tx }, p, rows.map((r) => r.key));
  const seen = rows.filter((r) => links.get(r.key)?.kind === 'item');
  if (!seen.length) return undefined;
  const ids = seen.map((r) => r.id);
  const states = new Map((await statesByIds(tx, ids)).map((s) => [s.id, s]));
  const on = await onItems(tx, at.org_id, ids);
  const waits = await runsWait(tx, { orgId: at.org_id, userId: at.user_id }, ids);
  const bodies = new Map((await tx.query<{ id: string; text: string }>('select id, text from item_bodies where id = any($1::text[])', [[...states.values()].flatMap((s) => (s.bodyId ? [s.bodyId] : []))])).map((b) => [b.id, b.text]));
  const told = new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const clock = (iso: string): string => told.format(new Date(iso));
  const lines = seen.flatMap((r) => {
    const s = states.get(r.id);
    if (!s) return [];
    const done = criteriaOf(bodies.get(s.bodyId ?? '') ?? '', s.ticks);
    const proven = done.length ? `; ${done.filter((c) => c.tick).length} of ${done.length} lines of its Done when proven` : '';
    return [`- ${s.key} "${clip(s.title)}"${r.here ? ', started here' : ''}: ${stands(s, on.get(r.id)?.find((c) => c.userId === at.user_id && c.works === 'start'), waits.get(r.id), p, clock)}${proven}.`];
  });
  const more = rows[0]!.n - rows.length;
  return `[The work agents do for this person, as it stands now: what this chat started, and what started, ended, got in line, or began to wait on them since their last message.\n${lines.join('\n')}${more > 0 ? `\n- and ${more} more` : ''}]`;
}
