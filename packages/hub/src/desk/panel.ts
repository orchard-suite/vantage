/**
 * The Desk's side panel (VAN-3135 point 8): what shipped lately, and a
 * timeline of what the reader and their agents did. Working now is the
 * Floor's own read, never a second count. Shipped work is to look at,
 * never to act on: nothing here waits on the reader.
 */
import { lineProse } from '../web/criteria-view.ts';
import type { Prose } from '../web/desk-stage-model.ts';
import { itemHref } from '../web/item-href.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { agentTitle } from '../auth/agent-shown.ts';
import { agentsShown } from '../auth/agents-shown.ts';
import { classOf, kindById, stateOf, type KindDef } from '../tracking/kinds.ts';
import type { EventData } from '../tracking/state.ts';
import { eventWhat } from '../tracking/event-text.ts';
import type { DeskRun, Act } from './acts.ts';
import { deliveryHref, type Delivery } from './delivery.ts';
import { actorRows } from '../models/actor-events.ts';
import { parseCarrierTarget } from '../tracking/commit-target.ts';
import { criteriaOf, evidenceText, pictureSrc } from '../tracking/criteria.ts';
import { fileViewHref } from '../tracking/file-preview.ts';
import { statesByIds } from '../tracking/store.ts';
import { runHref } from '../floor/words.ts';
import { ended, runStand, unrun } from '../jobs/run-state.ts';

/** How far back the panel reads. */
export const PANEL_DAYS = 14;
/** The most shipped items and timeline entries the panel lists. */
export const SHIPPED_SHOWN = 20;
export const TIMELINE_SHOWN = 150;
/** The most pictures a shipped item shows. */
const PICTURES = 4;

export interface Space {
  readonly slug: string;
  readonly name: string;
}

/** A line of a shipped item's Done when, with what proved it: a commit, a check, a note, or a picture (VAN-3135); null while it is open. */
export interface ShippedLine {
  readonly n: number;
  readonly line: Prose;
  readonly evidence: Prose | null;
  readonly picture?: { readonly name: string; readonly src: string };
}

/** One item that shipped: its title, its pictures, each line with its evidence, and the live thing it names. */
export interface Shipped {
  readonly key: string;
  readonly title: string;
  readonly href: string;
  readonly state: string;
  readonly at: Date;
  readonly space: Space;
  readonly pictures: readonly { readonly name: string; readonly src: string }[];
  readonly lines: readonly ShippedLine[];
  /** Where the shipped thing runs: the address of the newest deployment that carried its commits. */
  readonly live: string | null;
}

/** An item's page. */

/**
 * Whether an item's state is one it reaches only when its work shipped:
 * done, or entered by a move the hub makes on proof from work already
 * under way. Proof that only starts the work (a first commit moving a
 * planned item to building) ships nothing, and neither does proof that
 * stops it (nobody holds it any more, VAN-3136).
 */
export function shippedState(def: KindDef, state: string): boolean {
  const cls = classOf(def, state);
  if (cls === 'done') return true;
  if (cls === 'not-started') return false;
  return def.moves.some((m) => m.to === state && (m.who ?? []).length > 0 && (m.who ?? []).every((w) => w === 'proof') && classOf(def, m.from) !== 'not-started');
}

type ShippedRow = { id: string; key: string; title: string; state: string; kind_id: string; slug: string; name: string; at: Date };

/** The reader's items that shipped since an instant, the last two weeks unless told, newest first. */
export async function shippedLately(ctx: AppContext, p: Principal, since = new Date(Date.now() - PANEL_DAYS * 86_400_000)): Promise<Shipped[]> {
  if (p.viewAs) return [];
  // An item shipped when it entered the state it stands in, one past not started and short of parked: the owned index reads those that entered one since the instant, newest first.
  const rows = await ctx.dbRead.query<ShippedRow>(
    `select i.id, i.key, i.title, i.state, i.kind_id, w.slug, w.name, i.state_since as at
       from items i join workspaces w on w.id = i.workspace_id and w.disabled_at is null
      where i.org_id = $1 and i.owner_kind = 'user' and i.owner_id = $2 and i.class in ('in-progress', 'done') and i.state_since > $3
      order by i.state_since desc limit $4`,
    [p.orgId, p.userId, since, SHIPPED_SHOWN * 3],
  );
  const kinds = new Map<string, KindDef | undefined>();
  const kept: ShippedRow[] = [];
  for (const r of rows) {
    if (!kinds.has(r.kind_id)) kinds.set(r.kind_id, (await kindById(ctx.dbRead, r.kind_id))?.definition);
    const def = kinds.get(r.kind_id);
    if (def && shippedState(def, r.state)) kept.push(r);
    if (kept.length === SHIPPED_SHOWN) break;
  }
  if (!kept.length) return [];
  const ids = kept.map((r) => r.id);
  const [files, carried] = await Promise.all([
    ctx.dbRead.query<{ item_id: string; id: string; name: string }>("select item_id, id, name from item_files where item_id = any($1::text[]) and content_type like 'image/%' order by created_at", [ids]),
    ctx.dbRead.query<{ item_id: string; target: string }>("select item_id, target from item_links where item_id = any($1::text[]) and rel = 'proof' and target like 'deployed:%' order by ord desc", [ids]),
  ]);
  const [live, lines] = await Promise.all([liveOf(ctx, p.orgId, carried), linesOf(ctx, kept)]);
  return kept.map((r) => ({
    key: r.key,
    title: r.title,
    href: itemHref(r.slug, r.key),
    state: (kinds.get(r.kind_id) && stateOf(kinds.get(r.kind_id)!, r.state)?.text) ?? r.state,
    at: r.at,
    space: { slug: r.slug, name: r.name },
    pictures: files.filter((f) => f.item_id === r.id).slice(0, PICTURES).map((f) => ({ name: f.name, src: fileViewHref(r.key, f.id) })),
    lines: lines.get(r.id) ?? [],
    live: live.get(r.id) ?? null,
  }));
}

/** Each item's Done when, each line with the evidence that met it. */
async function linesOf(ctx: AppContext, rows: readonly { readonly id: string; readonly key: string }[]): Promise<Map<string, ShippedLine[]>> {
  const states = await statesByIds(ctx.dbRead, rows.map((r) => r.id));
  const bodies = new Map((await ctx.dbRead.query<{ id: string; text: string }>('select id, text from item_bodies where id = any($1::text[])', [states.flatMap((s) => (s.bodyId ? [s.bodyId] : []))])).map((b) => [b.id, b.text]));
  return new Map(
    states.map((s) => [
      s.id,
      criteriaOf(s.bodyId ? (bodies.get(s.bodyId) ?? '') : '', s.ticks).map((c) => {
        const src = c.tick ? pictureSrc(s.key, c.tick.evidence) : undefined;
        const e = c.tick?.evidence;
        return { n: c.n, line: lineProse(c.md ?? c.text), evidence: e ? lineProse(evidenceText(e)) : null, ...(src && e && 'name' in e ? { picture: { name: e.name, src } } : {}) };
      }),
    ]),
  );
}

/** Each item's live address: the newest of its deployments whose catalog names one. */
async function liveOf(ctx: AppContext, orgId: string, carried: readonly { readonly item_id: string; readonly target: string }[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const parsed = carried.map((c) => ({ item: c.item_id, d: parseCarrierTarget('deployed', c.target) })).filter((c): c is { item: string; d: NonNullable<typeof c.d> } => !!c.d);
  if (!parsed.length) return out;
  const urls = await ctx.dbRead.query<{ repository: string; environment: string; sha: string; url: string }>(
    `select d.repository, d.environment, d.sha, d.url from deployments d
      join unnest($2::text[], $3::text[], $4::text[]) as w(repository, environment, sha) on d.repository = w.repository and d.environment = w.environment and d.sha = w.sha
      where d.org_id = $1 and d.status = 'succeeded' and d.url is not null order by d.at desc`,
    [orgId, parsed.map((c) => c.d.repository), parsed.map((c) => c.d.name), parsed.map((c) => c.d.sha)],
  );
  for (const c of parsed) {
    const u = urls.find((x) => x.repository === c.d.repository && x.environment === c.d.name && x.sha === c.d.sha);
    if (u && !out.has(c.item)) out.set(c.item, u.url);
  }
  return out;
}

/** What a timeline entry is: a move, a change, an agent's run, or a job. */
export type EntryKind = 'move' | 'change' | 'run' | 'job';

/** Who did it: the reader, one of their agents, or one of their jobs. */
export interface Who {
  readonly id: string;
  readonly label: string;
  readonly kind: 'you' | 'agent' | 'job';
}

export interface Entry {
  readonly id: string;
  readonly at: Date;
  readonly kind: EntryKind;
  readonly who: Who;
  readonly space: Space | null;
  readonly text: string;
  readonly href: string | null;
  /** A job's run keeps its Ask: the run to ask about. */
  readonly ask?: string;
  /** A job's run: how it stands, and what it made in words; its line opens its delivery (VAN-5040). */
  readonly run?: { readonly state: string; readonly made: string | null };
  /** A job's move or tick, with Undo when it can be undone (VAN-5022). */
  readonly act?: { readonly id: string; readonly undo: boolean };
  /** It came after the reader last looked. */
  readonly fresh?: true;
}

/** Events that say nothing a person reads back: a claim kept alive, a step inside a run, a watch. */
const QUIET = ['renewed', 'run-stepped', 'watched', 'unwatched', 'timed', 'checkpoint'];
const RUNS = new Set(['claimed', 'held', 'released', 'run-started', 'run-ended', 'run-acted', 'ran']);
const MOVES = new Set(['moved', 'graded']);

/** The kind of entry an item event is. */
export function entryKind(type: string): EntryKind {
  return MOVES.has(type) ? 'move' : RUNS.has(type) ? 'run' : 'change';
}

type EventRow = { position: string; at: Date; type: string; data: EventData; agent_id: string | null; run: string | null; key: string; title: string; slug: string; name: string };

/** What the reader and their agents did to items, newest first, leaving out what a delivered run did: its delivery shows it. */
async function itemEntries(ctx: AppContext, p: Principal, delivered: ReadonlySet<string>): Promise<Entry[]> {
  // A person's newest events come from the kept rows, then the log is read by position and time, so each read opens only its own month (VAN-3122).
  const rows = await ctx.dbRead.query<EventRow>(
    `select e.position, e.at, e.type, e.data, e.agent_id, e.run, i.key, i.title, w.slug, w.name
       from (select a.position, a.at from ${actorRows('$1', '$2')} a where a.at > now() - make_interval(days => $3) and a.type <> all($4::text[]) order by a.at desc limit $5) mine
       join item_events e on e.position = mine.position and e.at = mine.at join items i on i.id = e.item_id join workspaces w on w.id = i.workspace_id and w.disabled_at is null
      order by e.at desc`,
    [p.orgId, p.userId, PANEL_DAYS, QUIET, TIMELINE_SHOWN],
  );
  const refOf = (r: EventRow) => ({ agent: r.agent_id, run: r.run });
  const shown = await agentsShown(ctx.dbRead, p.orgId, rows.filter((r) => r.agent_id).map(refOf));
  const agentOf = (r: EventRow): Entry['who'] => {
    const label = agentTitle(shown(refOf(r)), p.userId);
    return { id: `agent:${label}`, label, kind: 'agent' };
  };
  return rows.filter((r) => !r.run || !delivered.has(r.run)).map((r) => ({
    id: `e${r.position}`,
    at: r.at,
    kind: entryKind(r.type),
    who: r.agent_id ? agentOf(r) : { id: 'you', label: 'You', kind: 'you' },
    space: { slug: r.slug, name: r.name },
    text: `${r.key} (${r.title}): ${eventWhat(r.data)}`,
    href: itemHref(r.slug, r.key),
  }));
}

/** A job's run as one entry, new when it ran after the reader last looked; a run that made something opens its delivery, any other its own page. */
function runEntry(r: DeskRun, d: Delivery | undefined): Entry {
  const stand = runStand(r.state);
  const did = d ? `made ${d.words}` : unrun(stand) ? 'did not run' : ended(stand) ? 'ran' : stand === 'working' ? 'is working' : 'waits';
  return {
    id: `r${r.run}`,
    at: r.at,
    kind: 'job',
    who: jobWho(r.template),
    space: null,
    text: `${r.template}${r.space ? ` in ${r.space}` : ''} ${did}`,
    href: d ? deliveryHref(r.run) : runHref(r.run),
    ask: r.run,
    run: { state: r.state, made: d ? d.words : null },
    ...((d ? d.fresh : r.fresh) ? { fresh: true as const } : {}),
  };
}

const jobWho = (template: string): Who => ({ id: `job:${template}`, label: template, kind: 'job' });

/** A move or tick a job made that the reader has neither undone nor dismissed: Undo and Dismiss stay on it. */
function actEntry(a: Act): Entry {
  return { id: `a${a.id}`, at: a.at, kind: 'job', who: jobWho(a.template), space: null, text: a.title, href: a.href, act: { id: a.id, undo: a.undo } };
}

/** The reader's timeline: item events, job runs, and the job acts still open that no delivery holds, newest first, up to the panel's length. */
export async function timelineOf(ctx: AppContext, p: Principal, jobs: { readonly runs: readonly DeskRun[]; readonly acts: readonly Act[]; readonly delivered: readonly Delivery[] }): Promise<Entry[]> {
  if (p.viewAs) return [];
  const delivered = new Map(jobs.delivered.map((d) => [d.run, d]));
  const runs = new Set(delivered.keys());
  const all = [...(await itemEntries(ctx, p, runs)), ...jobs.runs.map((r) => runEntry(r, delivered.get(r.run))), ...jobs.acts.filter((a) => !runs.has(a.run)).map(actEntry)];
  return all.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, TIMELINE_SHOWN);
}
