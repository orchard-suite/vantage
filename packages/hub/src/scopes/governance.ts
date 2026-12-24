/**
 * Governance the hub keeps, for a tree from the catalog and a tree kept
 * here alike (VAN-3091): the topics each scope hands out, with their
 * owner, steward, and `applies` (VAN-3092), and where a scope takes its
 * house lines from (`rules_from`). The catalog keeps the organization
 * chart; these are the organization's choices. Each change is an event
 * with who made it and when; a batch is one act, and undoing it is a new
 * batch that sets each thing it touched back. One fold turns the events
 * into the state. A scope's home workspace is kept the same way (VAN-3093).
 */
import { z } from 'zod';
import type { Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { shared } from '../shared/held.ts';
import type { Surface } from '../audit.ts';
import { TopicGrantSchema, TopicName, type TopicGrant } from './topics.ts';

const ScopeId = z.string().min(1);

/** One change to governance: a value set, or taken away with null. */
export const GovernanceChangeSchema = z.discriminatedUnion('what', [
  z.object({ what: z.literal('topic'), scope: ScopeId, topic: TopicName, grant: TopicGrantSchema.nullable() }).strict(),
  z.object({ what: z.literal('rules_from'), scope: ScopeId, from: ScopeId.nullable() }).strict(),
  z.object({ what: z.literal('home'), scope: ScopeId, workspace: z.string().min(1).nullable() }).strict(),
]);
export type GovernanceChange = z.output<typeof GovernanceChangeSchema>;

export interface GovernanceEvent {
  readonly seq: number;
  readonly batch: string;
  readonly at: Date;
  readonly by: string;
  readonly surface: string;
  readonly change: GovernanceChange;
  /** The batch this one undid. */
  readonly undoes?: string;
}

export interface GovernanceState {
  /** Scope to the topics it hands out. */
  readonly topics: ReadonlyMap<string, Readonly<Record<string, TopicGrant>>>;
  /** Scope to the scope it takes house lines from, where it names one beside its parent. */
  readonly rulesFrom: ReadonlyMap<string, string>;
  /** Scope to the slug of its home workspace (VAN-3093). */
  readonly homes: ReadonlyMap<string, string>;
}

/** What one change sets: the same key twice means the later one wins. */
export const changeKey = (c: GovernanceChange): string => (c.what === 'topic' ? `topic ${c.scope} ${c.topic}` : `${c.what} ${c.scope}`);

/** The state the events leave, in order. */
export function fold(events: readonly Pick<GovernanceEvent, 'change'>[]): GovernanceState {
  const topics = new Map<string, Record<string, TopicGrant>>();
  const rulesFrom = new Map<string, string>();
  const homes = new Map<string, string>();
  for (const { change: c } of events) {
    if (c.what === 'topic') {
      const held = { ...(topics.get(c.scope) ?? {}) };
      if (c.grant) held[c.topic] = c.grant;
      else delete held[c.topic];
      if (Object.keys(held).length) topics.set(c.scope, held);
      else topics.delete(c.scope);
    } else if (c.what === 'home') {
      if (c.workspace) homes.set(c.scope, c.workspace);
      else homes.delete(c.scope);
    } else if (c.from) rulesFrom.set(c.scope, c.from);
    else rulesFrom.delete(c.scope);
  }
  return { topics, rulesFrom, homes };
}

/** The value a key held in a state, as a change that sets it back. */
function valueIn(s: GovernanceState, c: GovernanceChange): GovernanceChange {
  if (c.what === 'topic') return { what: 'topic', scope: c.scope, topic: c.topic, grant: s.topics.get(c.scope)?.[c.topic] ?? null };
  if (c.what === 'home') return { what: 'home', scope: c.scope, workspace: s.homes.get(c.scope) ?? null };
  return { what: 'rules_from', scope: c.scope, from: s.rulesFrom.get(c.scope) ?? null };
}

/** The changes that undo a batch: each key it touched, set back to what it held before the batch. */
export function undoOf(events: readonly GovernanceEvent[], batch: string): GovernanceChange[] {
  const first = events.findIndex((e) => e.batch === batch);
  if (first < 0) return [];
  const before = fold(events.slice(0, first));
  const seen = new Map<string, GovernanceChange>();
  for (const e of events) if (e.batch === batch && !seen.has(changeKey(e.change))) seen.set(changeKey(e.change), valueIn(before, e.change));
  return [...seen.values()];
}

/** Only the changes that move something from the state they meet. */
export function moving(s: GovernanceState, changes: readonly GovernanceChange[]): GovernanceChange[] {
  const same = (a: GovernanceChange, b: GovernanceChange): boolean => JSON.stringify(a) === JSON.stringify(b);
  const last = new Map(changes.map((c) => [changeKey(c), c]));
  return [...last.values()].filter((c) => !same(valueIn(s, c), c));
}

interface EventRow {
  readonly seq: string | number;
  readonly batch: string;
  readonly at: Date;
  readonly by: string;
  readonly surface: string;
  readonly change: GovernanceChange;
  readonly undoes: string | null;
}

export async function governanceEvents(db: Db, orgId: string): Promise<GovernanceEvent[]> {
  const rows = await db.query<EventRow>('select seq, batch, at, by, surface, change, undoes from governance_events where org_id = $1 order by seq', [orgId]);
  return rows.map((r) => ({ seq: Number(r.seq), batch: r.batch, at: r.at, by: r.by, surface: r.surface, change: r.change, ...(r.undoes ? { undoes: r.undoes } : {}) }));
}

/** The governance the hub keeps over the tree, folded from its events; held while the tree stands still (VAN-3123 point 4). */
export function governanceState(db: Db, orgId: string): Promise<GovernanceState> {
  return shared(db, orgId, ['scopes'], 'governance', async () => fold(await governanceEvents(db, orgId)));
}

/** Appends one batch of changes, and answers its id. */
export async function appendGovernance(db: Db, orgId: string, by: string, surface: Surface, changes: readonly GovernanceChange[], undoes?: string): Promise<string> {
  const batch = randomId();
  for (const c of changes) await db.query('insert into governance_events (org_id, batch, by, surface, change, undoes) values ($1, $2, $3, $4, $5, $6)', [orgId, batch, by, surface, JSON.stringify(c), undoes ?? null]);
  return batch;
}

/** A change in words, for an answer and the history. */
export function changeText(c: GovernanceChange): string {
  if (c.what === 'home') return c.workspace ? `${c.scope} has its home in space ${c.workspace}` : `${c.scope} has no home space`;
  if (c.what === 'rules_from') return c.from ? `${c.scope} takes house lines from ${c.from}` : `${c.scope} takes house lines from its parent`;
  if (!c.grant) return `${c.scope} takes back topic ${c.topic}`;
  const to = c.grant.owner !== undefined ? `scope ${c.grant.owner}` : `space ${c.grant.workspace}`;
  return `${c.scope} hands topic ${c.topic}${c.grant.name ? ` (${c.grant.name})` : ''} to ${to}${c.grant.steward ? `, steward ${c.grant.steward}` : ''}${c.grant.applies ? `; it applies ${c.grant.applies}` : ''}`;
}
