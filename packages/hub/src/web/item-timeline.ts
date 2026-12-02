/**
 * An item's timeline as its page draws it (VAN-5017): one stream of what
 * people, agents, and proof did, oldest first, each entry saying who wrote
 * it and every field it changed, old to new. The events are the item's own
 * log (VAN-3006); this file folds them in order, keeping what each field
 * held, so a change reads "Size: not set → M" without a second store.
 */
import type { AppContext } from '../context.ts';
import type { Found } from '../tracking/access.ts';
import { NEXT_ROUND, type EventData, type LabelValue, type LinkRel, type Owner } from '../tracking/state.ts';
import { ACTED } from '../tracking/live-run.ts';
import { people } from '../tracking/read.ts';
import { agentLabels } from '../auth/agents.ts';
import { ownerKey, ownerLabels } from '../tracking/owner.ts';
import { linkText } from '../tracking/links.ts';

/** Who wrote an entry: a person, an agent for a person, or the hub acting on proof. */
export type TimelineBy = 'person' | 'agent' | 'proof';

export interface FieldChange {
  readonly field: string;
  /** Absent when the field was not set. */
  readonly from?: string;
  readonly to?: string;
}

export interface TimelineEntry {
  readonly at: string;
  readonly by: TimelineBy;
  /** The person's address, the agent's label, or "Proof". */
  readonly who: string;
  /** For an agent: the person it acts for. */
  readonly for?: string;
  /** What happened, in a few words, with no one named. */
  readonly what: string;
  readonly changes: readonly FieldChange[];
  /** A note, a question, or a run's summary, as Markdown. */
  readonly text?: string;
  /** A run's proof: commits, releases, links. */
  readonly proof?: readonly string[];
}

/** One stored event, with who made it already named. */
export interface RawEvent {
  readonly at: string;
  readonly data: EventData;
  readonly actor?: string;
  readonly agent?: string;
  /** Each link's target as a person reads it, by target. */
  readonly target?: string;
}

const label = (v: LabelValue | null | undefined): string | undefined => (v === null || v === undefined || v === '' ? undefined : Array.isArray(v) ? v.join(', ') : String(v));
const fieldName = (k: string): string => k.charAt(0).toUpperCase() + k.slice(1);
const change = (field: string, from: string | undefined, to: string | undefined): FieldChange[] => (from === to ? [] : [{ field, ...(from !== undefined ? { from } : {}), ...(to !== undefined ? { to } : {}) }]);

/**
 * Folds an item's events, oldest first, into entries. `owners` names each
 * owner by its key and `names` each person by id, so a change of owner or
 * holder reads old to new. Events that only move its place in a list are
 * left out: they change nothing a reader follows.
 */
export function foldTimeline(events: readonly RawEvent[], names: ReadonlyMap<string, string>, owners: ReadonlyMap<string, string>): TimelineEntry[] {
  let state: string | undefined;
  let title: string | undefined;
  let owner: string | undefined;
  let scope: string | undefined;
  let holders: string[] = [];
  let labels: Record<string, LabelValue> = {};
  const out: TimelineEntry[] = [];
  const nameOf = (id: string): string => names.get(id) ?? 'a person';
  const ownerName = (o: Owner | null | undefined): string | undefined => (o ? (owners.get(ownerKey(o)) ?? 'someone') : undefined);
  const setLabels = (next: Readonly<Record<string, LabelValue | null>>): FieldChange[] => {
    const cs: FieldChange[] = [];
    const merged = { ...labels };
    for (const [k, v] of Object.entries(next)) {
      cs.push(...change(fieldName(k), label(labels[k]), label(v)));
      if (v === null) delete merged[k];
      else merged[k] = v;
    }
    labels = merged;
    return cs;
  };
  const held = (next: string[]): FieldChange[] => {
    const from = holders.map(nameOf).join(', ') || undefined;
    holders = next;
    return change('Held by', from ?? 'Nobody', next.map(nameOf).join(', ') || 'Nobody');
  };
  for (const e of events) {
    const d = e.data;
    const by: TimelineBy = e.agent ? 'agent' : e.actor ? 'person' : 'proof';
    const who = e.agent ?? e.actor ?? 'Proof';
    const base = { at: e.at, by, who, ...(e.agent && e.actor ? { for: e.actor } : {}) };
    const push = (what: string, changes: FieldChange[] = [], extra: Partial<Pick<TimelineEntry, 'text' | 'proof'>> = {}): void => {
      out.push({ ...base, what, changes, ...extra });
    };
    switch (d.type) {
      case 'created':
        state = d.state;
        title = d.title;
        owner = ownerName(d.owner);
        scope = d.scope ?? undefined;
        labels = { ...d.labels };
        push(d.imported ? `brought it in from ${d.imported.ticket}` : 'created it', [...change('State', undefined, d.state), ...(owner ? change('Owner', undefined, owner) : []), ...Object.entries(d.labels).flatMap(([k, v]) => change(fieldName(k), undefined, label(v)))]);
        break;
      case 'changed': {
        const cs = [...(d.title !== undefined ? change('Title', title, d.title) : []), ...(d.labels ? setLabels(d.labels) : []), ...(d.revision !== undefined ? change('Revision', undefined, d.revision) : [])];
        if (d.title !== undefined) title = d.title;
        push(d.bodyId && !cs.length ? 'edited what the work is' : d.bodyId ? 'changed it and edited what the work is' : 'changed it', cs);
        break;
      }
      case 'moved': {
        const cs = change('State', state ?? d.from, d.to);
        state = d.to;
        push(d.question ? (d.options ? `asked, offering ${d.options.join(', ')}` : 'asked') : d.answer !== undefined ? `answered ${d.answer}` : d.grade ? `moved it, done, ${d.grade}` : 'moved it', cs, d.note ? { text: d.note } : {});
        break;
      }
      case 'restated':
        push('restated it, as its kind changed', change('State', state ?? d.from, d.to));
        state = d.to;
        break;
      case 'mirrored': {
        const cs = [...(d.state !== undefined ? change('State', state, d.state) : []), ...(d.title !== undefined ? change('Title', title, d.title) : []), ...(d.labels ? setLabels(d.labels) : []), ...(d.owner !== undefined ? change('Owner', owner, ownerName(d.owner)) : [])];
        if (d.state !== undefined) state = d.state;
        if (d.title !== undefined) title = d.title;
        if (d.owner !== undefined) owner = ownerName(d.owner);
        push('read a change from its tracker', cs);
        break;
      }
      case 'relabeled':
        push('relabeled it, as its kind changed', setLabels(d.labels));
        break;
      case 'graded':
        push(`graded it ${d.grade}`, [], d.note ? { text: d.note } : {});
        break;
      case 'claimed':
        push(d.back ? 'took back its claim' : 'claimed it', held(holders.includes(d.userId) ? holders : [...holders, d.userId]));
        break;
      case 'renewed':
        break;
      case 'held':
        push('held it', held(holders.includes(d.userId) ? holders : [...holders, d.userId]));
        break;
      case 'released':
        push(d.how === 'stopped' ? "stopped the agent's run" : d.how && d.how !== 'released' ? `released it: its run ${d.how === 'finished' ? 'finished' : d.how === 'exited' ? 'exited before it finished' : d.how === 'lost' ? 'stopped answering' : 'lapsed'}` : 'released it', held(holders.filter((h) => h !== d.userId)));
        break;
      case 'watched':
        push('started watching it');
        break;
      case 'unwatched':
        push('stopped watching it');
        break;
      case 'noted':
        push(d.to ? (d.to === NEXT_ROUND ? 'wrote to its next run' : `wrote to run ${d.to}`) : 'noted', [], { text: `${d.text}${d.from ? `\n\nFrom ${d.from}` : ''}` });
        break;
      // A run's steps live in its runs panel; the timeline keeps its start, its end, and what a person did about it (VAN-3065).
      case 'run-started':
        push(`started round ${d.round} on ${d.runtime}${d.stage ? `, ${d.stage}` : ''}`);
        break;
      case 'run-stepped':
        break;
      case 'run-ended':
        push(`ended its run ${d.outcome}`, [], { ...(d.summary ? { text: d.summary } : {}), ...(d.commits?.length || d.pulls?.length ? { proof: [...(d.commits ?? []), ...(d.pulls ?? [])] } : {}) });
        break;
      case 'run-acted':
        push(`${ACTED[d.act]} the run`);
        break;
      case 'measured':
        push(`measured ${d.value}`, [], d.note ? { text: d.note } : {});
        break;
      case 'attached':
        push(`attached ${d.name}`);
        break;
      case 'placed':
      case 'against':
        break;
      case 'linked':
        push(`added a "${d.rel.replace('-', ' ')}" link to ${e.target ?? d.target}`);
        break;
      case 'unlinked':
        push(`removed a "${d.rel.replace('-', ' ')}" link to ${e.target ?? d.target}`);
        break;
      case 'ran':
        push('reported its run', [], { text: d.run.summary, ...(d.run.proof.length ? { proof: d.run.proof } : {}) });
        break;
      case 'erased':
        push('erased part of its history', [], { text: d.reason });
        break;
      case 'assigned': {
        const next = ownerName(d.owner);
        push(next ? 'gave it an owner' : 'left it with no owner', change('Owner', owner ?? 'Nobody', next ?? 'Nobody'));
        owner = next;
        break;
      }
      case 'delegated':
        push(d.to ? (d.to.agentId ? 'delegated it to one agent' : "delegated it to the owner's agents") : 'took the delegation back');
        break;
      case 'scoped':
        push('moved it to another scope', change('Scope', scope ?? 'its workspace', d.scope ?? 'its workspace'));
        scope = d.scope ?? undefined;
        break;
    }
  }
  return out;
}

/** The most events a page folds; an item with more starts its timeline at the newest of them. */
const TIMELINE_MAX = 500;

/** An item's timeline from its log, oldest first. */
export async function timelineOf(ctx: AppContext, f: Found): Promise<{ entries: TimelineEntry[]; total: number }> {
  const rows = await ctx.dbRead.query<{ at: Date; actor_id: string | null; agent_id: string | null; data: EventData }>(
    `select * from (select at, actor_id, agent_id, data, position from item_events where item_id = $1 order by position desc limit ${TIMELINE_MAX}) e order by position`,
    [f.item.id],
  );
  const ids = rows.flatMap((r) => [r.actor_id, ...(r.data.type === 'claimed' || r.data.type === 'held' || r.data.type === 'released' ? [r.data.userId] : [])]);
  const [names, agents, owners] = await Promise.all([
    people(ctx, ids),
    agentLabels(ctx.dbRead, rows.map((r) => r.agent_id)),
    ownerLabels(ctx.dbRead, rows.map((r) => (r.data.type === 'created' || r.data.type === 'assigned' || r.data.type === 'mirrored' ? (r.data.owner ?? null) : null))),
  ]);
  const targets = new Map<string, string>();
  for (const r of rows) {
    if ((r.data.type === 'linked' || r.data.type === 'unlinked') && !targets.has(r.data.target)) targets.set(r.data.target, await linkText(ctx, r.data.rel as LinkRel, r.data.target).catch(() => r.data.type === 'linked' || r.data.type === 'unlinked' ? r.data.target : ''));
  }
  const events = rows.map((r): RawEvent => ({
    at: new Date(r.at).toISOString(),
    data: r.data,
    ...(r.actor_id ? { actor: names.get(r.actor_id) ?? 'a person' } : {}),
    ...(r.agent_id ? { agent: agents.get(r.agent_id) ?? 'an agent' } : {}),
    ...(r.data.type === 'linked' || r.data.type === 'unlinked' ? { target: targets.get(r.data.target) ?? r.data.target } : {}),
  }));
  return { entries: foldTimeline(events, names, owners), total: f.item.events };
}
