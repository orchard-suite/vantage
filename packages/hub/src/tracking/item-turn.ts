/**
 * What an item's next turn reads, gathered in one place: who owns, asked,
 * holds, and claims it, and its Done when. The card and the Desk both ask
 * here, so the two never disagree on whose turn it is (VANR-398).
 */
import type { QuestionShape } from './question-shape.ts';
import { RULE_ACTOR, ruleLabels } from './rules.ts';
import { oneByOne, type TurnReads } from './turn-reads.ts';
import type { AppContext } from '../context.ts';
import { personLabels } from '../auth/people.ts';
import { agentsShown } from '../auth/agents-shown.ts';
import type { AgentShown } from '../auth/agent-shown.ts';
import { maybe } from '../db/db.ts';
import { byId } from '../load/loader.ts';
import { clockOf } from '../day.ts';
import { criteriaOf, type Criterion } from './criteria.ts';
import type { KindDef } from './kinds.ts';
import { claimHolds } from './liveness.ts';
import { ownerKey, ownerLabels } from './owner.ts';
import type { ItemState } from './state.ts';
import { turnOf, type Turn } from './turn.ts';
import { DESK_QUEUE, HUB_QUEUE, type Mover } from './mover.ts';
import type { Heard, OnWorks } from '../sprout/on-item.ts';
import type { ConversationState } from '../sprout/contract.ts';

/** Who each actor is: a person by their address or name, a connector that wrote as its own app by its name, or a kind's rule by its own. */
export async function people(ctx: AppContext, ids: readonly (string | null)[]): Promise<Map<string, string>> {
  const want = [...new Set(ids.filter((x): x is string => !!x))];
  if (!want.length) return new Map();
  const rows = [...(await personLabels(ctx.db, want))].map(([id, label]) => ({ id, label }));
  const connectors = want.filter((id) => id.startsWith(CONNECTOR)).map((id) => id.slice(CONNECTOR.length));
  const apps = connectors.length ? await ctx.db.query<{ id: string; name: string }>('select id, name from sources where id = any($1::text[])', [connectors]) : [];
  // Asked only where a rule acted: a wait for nothing sends what comes next a trip later.
  const rules = want.some((id) => id.startsWith(RULE_ACTOR)) ? await ruleLabels(ctx.db, want) : [];
  return new Map([...rows.map((r) => [r.id, r.label] as const), ...apps.map((r) => [`${CONNECTOR}${r.id}`, r.name] as const), ...rules]);
}

/** How the log names a connector that wrote as its own app. */
const CONNECTOR = 'connector:';

/** "<agent> for <person>", or the person alone for their own act (VAN-2009). */
export const actingText = (person: string, agent: string | undefined): string => (agent ? `${agent} for ${person}` : person);

/** Who works an item now: who, the instant the claim ends, and when a beating run was last heard. */
export interface Working {
  readonly by: string;
  /** The agent that works it, as a page draws it; none for a person's own claim. */
  readonly agent?: AgentShown;
  readonly until: string;
  /** For a run whose bridge beats: when it was last heard; its claim lasts while it beats, not until `until`. */
  readonly seen?: string;
}

/** A live claim in one line: who works it, for whom, until when or while it beats, and its run; none when its run ended or went quiet (VAN-3080). */
export async function claimOf(ctx: AppContext, item: ItemState): Promise<{ claim: string; working: Working } | Record<string, never>> {
  const c = item.claim;
  if (!c || !(await claimHolds(ctx.dbRead, item.orgId, c))) return {};
  const person = (await people(ctx, [c.userId])).get(c.userId) ?? 'a person';
  const ref = { agent: c.agentId, run: c.run, user: c.userId };
  const agent = c.agentId ? (await agentsShown(ctx.dbRead, item.orgId, [ref]))(ref) : undefined;
  const by = actingText(person, agent?.label);
  const at = { by, ...(agent ? { agent } : {}), until: c.until };
  const run = await maybe<{ seen: Date | null }>(ctx.dbRead, 'select greatest(seen_at, last_at) as seen from runs where org_id = $1 and id = $2 and beats', [item.orgId, c.run]);
  const short = c.run.replace(/^(user|agent):/, '').slice(0, 8);
  if (run?.seen) return { claim: `${by}, working now, last heard ${clockOf(run.seen)}, run ${short}`, working: { ...at, seen: new Date(run.seen).toISOString() } };
  return { claim: `${by} until ${clockOf(c.until)}, run ${short}`, working: at };
}


/** An item's body, read with the request's other bodies in one statement (VAN-3123). */
export async function bodyOf(ctx: AppContext, item: Pick<ItemState, 'bodyId'>): Promise<string> {
  if (!item.bodyId) return '';
  const read = async (ids: readonly string[]) => new Map((await ctx.db.query<{ id: string; text: string }>('select id, text from item_bodies where id = any($1::text[])', [[...ids]])).map((b) => [b.id, b.text]));
  return (await byId('item-body', item.bodyId, ['item_bodies'], read)) ?? '';
}

export async function criteriaCard(ctx: AppContext, item: ItemState, hasBody: boolean): Promise<{ criteria?: Criterion[] }> {
  const criteria = hasBody ? criteriaOf(await bodyOf(ctx, item), item.ticks) : [];
  return criteria.length ? { criteria } : {};
}


/** The people an item's turn names, in the card's words, and what it reads them from. */
export interface TurnParts {
  readonly owner: string | null;
  readonly asker: string | null;
  readonly holders: readonly string[];
  readonly claim: { claim: string; working: Working } | Record<string, never>;
  readonly criteria: { criteria?: Criterion[] };
  /** The conversations that work it now, by whose they are (VAN-5085). */
  readonly talking: { talking?: Talking[] };
}

/** A conversation that works the item now (VAN-5085): which, whose it is, by name, how it works it, where it stands, and since when. Its words stay its person's (VAN-5029): only they open it. */
export interface Talking {
  readonly id: string;
  readonly state: ConversationState;
  readonly userId: string;
  readonly by: string;
  readonly works: OnWorks;
  readonly since: string;
  /** When its last turn ended, once one has. */
  readonly ended?: string;
  /** The newest answer to what it asked here, and whether it has heard it. */
  readonly answered?: Heard;
  /** Its next turn waits for a free place on the shared host. */
  readonly line?: true;
}

/** An item's next turn, with the parts the card shows beside it. */
export async function itemTurn(ctx: AppContext, item: ItemState, def: KindDef, r: TurnReads = oneByOne(ctx)): Promise<{ readonly turn: Turn | undefined; readonly parts: TurnParts }> {
  const who = await r.people([item.askerId, ...item.holders]);
  const owner = item.owner ? ((await r.labels([item.owner])).get(ownerKey(item.owner)) ?? 'a person') : null;
  const criteria = !def.owner ? criteriaOf(await r.body(item), item.ticks) : [];
  const parts: TurnParts = {
    owner,
    asker: item.askerId ? (who.get(item.askerId) ?? 'a person') : null,
    holders: item.holders.map((h) => who.get(h) ?? 'a person'),
    claim: item.claim ? await claimOf(ctx, item) : {},
    criteria: criteria.length ? { criteria } : {},
    talking: await talkingOf(item, r),
  };
  const turn = await turnOf(ctx, { item, def, owner: parts.owner, asker: parts.asker, holders: parts.holders, claim: parts.claim.claim, criteria: parts.criteria.criteria }, r);
  return { turn, parts };
}

/** The conversations that work the item now, each named by its person. */
async function talkingOf(item: ItemState, r: TurnReads): Promise<{ talking?: Talking[] }> {
  const on = await r.talking(item);
  if (!on.length) return {};
  const who = await r.people(on.map((c) => c.userId));
  return { talking: on.map((c) => ({ id: c.id, state: c.state, userId: c.userId, by: who.get(c.userId) ?? 'a person', works: c.works, since: c.since, ...(c.ended ? { ended: c.ended } : {}), ...(c.answered ? { answered: c.answered } : {}), ...(c.line ? { line: true as const } : {}) })) };
}

/** The conversations that work the item, in one line: each person, how, and since when. */
export const talkingText = (talking: readonly Talking[], step: string): string => talking.map((t) => `${t.by} ${t.works === 'step' ? `works its ${step} step with Sprout` : 'has Sprout work it to done'} since ${clockOf(t.since)}`).join('; ');

/** Who moves next, as the card says it: what kind, who by name, and since when (ORC-4026). */
export async function moverLine(ctx: AppContext, m: Mover): Promise<string> {
  const since = `since ${clockOf(m.since)}`;
  if (m.kind === 'nobody') return `nobody, ${since}: a fault (${m.fault === 'orphan' ? 'orphan: its work shipped and nothing says what is left' : 'unowned: it waits on its owner and has none'})`;
  if (m.kind === 'run') return `run ${m.who.replace(/^(user|agent):/, '').slice(0, 8)}, ${since}`;
  if (m.kind === 'queue' && m.who === HUB_QUEUE) return `queue: the hub, ${since}`;
  if (m.kind === 'queue' && m.who === DESK_QUEUE) return `queue: its service desk, ${since}`;
  const [kind, id] = m.kind === 'queue' ? (m.who.split(':') as [string, string]) : ['user', m.who];
  const owner = kind === 'team' ? ({ kind: 'team', id } as const) : ({ kind: 'user', id } as const);
  const name = (await ownerLabels(ctx.db, [owner])).get(ownerKey(owner)) ?? (kind === 'team' ? 'a team' : 'a person');
  if (m.kind === 'queue') return kind === 'team' ? `queue: team ${name}, ${since}` : `queue: the agents acting for ${name}, ${since}`;
  return `${m.kind === 'machine' ? `machine of ${name}` : `person ${name}`}, ${since}`;
}


/**
 * An open question or step as an agent reads it on the item's card: what it
 * is, its heading, and its words whole, with the choices it offers. The
 * card is where an agent learns what the item waits on its person for, so
 * it can explain the ask without the page.
 */
export function askText(q: QuestionShape & { readonly text: string; readonly options?: readonly string[] }): string {
  const choices = q.step ? [] : (q.choices?.map((c) => c.label) ?? q.options ?? []);
  return `${q.step ? 'step' : 'question'}${q.header ? ` "${q.header}"` : ''}: ${q.text}${choices.length ? `\nchoices: ${choices.join('; ')}` : ''}`;
}
