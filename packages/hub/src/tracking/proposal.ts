/**
 * A proposal (VAN-3028): an item of the shipped kind `proposal` whose body
 * holds a set of changes to the plan in a `proposal` block, with a reason
 * and the evidence for it. The hub resolves each change against the plan
 * now and shows it as a diff, with what it does to the milestones the
 * changed items gather toward. A proposal records the plan it was made
 * against, and goes stale when what one of its changes reads moves first
 * (VAN-3177); its owner then accepts it as it reads now, or declines it.
 */
import { tooLongError, WRITTEN_TITLE_RULE } from '@vantage/model/too-long';
import { parse } from 'yaml';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest, HttpError } from '../http.ts';
import { findItem, type Found } from './access.ts';
import { kindNamed, rootOf, stateOf, type KindDef, type KindRow } from './kinds.ts';
import { heldLink, linkTarget } from './links.ts';
import { nestedUnder } from './nesting.ts';
import { namedCommit } from './commit-check.ts';
import { parseCommitTarget } from './commit-target.ts';
import { bodyOf } from './read.ts';
import { checkMove, membersOf, type GateAnswer, type Members } from './gate.ts';
import { groundOf, type Ground } from './ground.ts';
import type { Place } from './rank.ts';
import { checkLabels, needsLabels } from './labels.ts';
import { LINK_RELS, TITLE_MAX, type EventData, type ItemState, type LabelValue, type LinkRel } from './state.ts';
import { SupportSchema } from '@vantage/model';
import { evidenceText } from '../graph/item-lines.ts';
import { findWebQuotes } from '../graph/settle.ts';
import { proposalLenses, type Lens } from './proposal-lens.ts';
import { refuseNever } from './proposal-never.ts';
import { planReshape, SPLIT_MAX, type Plan, type Reshape } from './reshape.ts';
import { isSetup, resolveSetup, type SetupResolved } from './setup-change.ts';
import { pageChangeLine, resolvePageChange, type PageResolved } from '../pages/change.ts';
import { ViewIdSchema } from '../prefs/board-views.ts';
import { isPlan, planName, planNamed, planPlace, refuseUnplannable } from './plans.ts';
import { changeCard, type ChangeCard } from './proposal-card.ts';
import { checkRefresh, planToArrange } from './plan-refresh.ts';

export function isProposal(def: KindDef): boolean {
  return rootOf(def) === 'proposal';
}

const Label = z.union([z.string(), z.number()]);
const PlaceSchema = z.union([z.enum(['first', 'last']), z.object({ before: z.string() }).strict(), z.object({ after: z.string() }).strict()]);
/** The longest kind document a proposal carries. */
const KIND_YAML_MAX = 100_000;
const Id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/, 'a change id is short: c1, move-cache');
/** Why a change is made, in one line. */
const Why = z.string().trim().min(1).max(200, tooLongError('why', 'why is one line of at most 200 characters'));
/** The most items one plan's order or refresh names. */
const PLAN_MAX = 300;
const PieceSchema = z.object({ title: z.string().min(1).max(TITLE_MAX, tooLongError('title', WRITTEN_TITLE_RULE)), body: z.string().max(20_000).optional(), labels: z.record(z.string(), Label).optional(), links: z.array(z.object({ rel: z.string(), target: z.string() }).strict()).max(50).optional() }).strict();
const ChangeSchema = z.discriminatedUnion('do', [
  // `plan` puts the new item in an open plan, last, or where the proposal's `arrange` names it by the change's id.
  z.object({ id: Id, do: z.literal('create'), kind: z.string(), title: z.string().min(1).max(TITLE_MAX, tooLongError('title', WRITTEN_TITLE_RULE)), labels: z.record(z.string(), Label).optional(), parent: z.string().optional(), body: z.string().max(20_000).optional(), plan: z.string().min(1).optional() }).strict(),
  z.object({ id: Id, do: z.literal('label'), item: z.string(), label: z.string(), to: Label.nullable() }).strict(),
  z.object({ id: Id, do: z.literal('order'), item: z.string(), place: PlaceSchema }).strict(),
  // A plan's work (VAN-3211): the plan by its key or name, or the id of the change in this proposal that makes it; null takes the item out.
  z.object({ id: Id, do: z.literal('plan'), item: z.string(), plan: z.string().min(1).nullable(), place: PlaceSchema.optional(), why: Why.optional() }).strict(),
  // A plan's whole order in one change (plan-refresh.ts): its open work, first to last, counting what this proposal adds.
  z.object({ id: Id, do: z.literal('arrange'), plan: z.string().min(1), items: z.array(z.string().min(1)).min(1).max(PLAN_MAX), why: Why.optional() }).strict(),
  // A wait's target may be an item an earlier change makes: a create by its id, or a split's piece as `<id>.<n>`.
  z.object({ id: Id, do: z.literal('link'), item: z.string(), rel: z.enum(LINK_RELS), target: z.string(), remove: z.boolean().optional(), why: Why.optional() }).strict(),
  z.object({ id: Id, do: z.literal('drop'), item: z.string(), note: z.string().max(4_000, tooLongError('note', `a note is at most 4000 characters`)).optional() }).strict(),
  z.object({ id: Id, do: z.literal('report'), item: z.string(), note: z.string().trim().min(1, 'a report says why the work is done').max(4_000, tooLongError('note', `a note is at most 4000 characters`)), proof: z.array(z.string().max(300)).max(20).default([]) }).strict(),
  z.object({ id: Id, do: z.literal('promote'), item: z.string(), criterion: z.union([z.number().int().min(1), z.string()]), kind: z.string().optional() }).strict(),
  z.object({ id: Id, do: z.literal('demote'), item: z.string(), note: z.string().max(4_000, tooLongError('note', `a note is at most 4000 characters`)).optional() }).strict(),
  z.object({ id: Id, do: z.literal('split'), item: z.string(), into: z.array(PieceSchema).min(2).max(SPLIT_MAX), note: z.string().max(4_000, tooLongError('note', `a note is at most 4000 characters`)).optional() }).strict(),
  z.object({ id: Id, do: z.literal('merge'), item: z.string(), into: z.string(), note: z.string().max(4_000, tooLongError('note', `a note is at most 4000 characters`)).optional() }).strict(),
  // A space's setup, which only its leads change (VAN-3179): a kind's whole document, or one of a board's shared views.
  z.object({ id: Id, do: z.literal('kind'), space: z.string().min(1), document: z.string().min(1).max(64), base: z.string().min(1).nullable(), yaml: z.string().min(1).max(KIND_YAML_MAX) }).strict(),
  z.object({ id: Id, do: z.literal('board'), space: z.string().min(1), board: z.string().min(1), view: ViewIdSchema, set: z.record(z.string(), z.unknown()).optional(), remove: z.boolean().optional() }).strict(),
  z.object({ id: Id, do: z.literal('query'), space: z.string().min(1), query: z.string().min(1).max(64), unshare: z.literal(true) }).strict(),
  z.object({ id: Id, do: z.literal('dashboard'), space: z.string().min(1), dashboard: z.string().min(1).max(64), remove: z.literal(true) }).strict(),
  // The words a stale page needs changed (VAN-3047); no edits says it is right as it stands. Accepting it confirms the page.
  z.object({ id: Id, do: z.literal('page'), page: z.string().min(1), edits: z.array(z.object({ in: z.string().min(1).optional(), old: z.string().min(1).max(20_000), new: z.string().max(20_000) }).strict()).max(40).default([]) }).strict(),
]);
/** At most this long, the one line a proposal says it holds up: what stays stuck until it is accepted. */
export const HOLDS_MAX = 200;

/** A cause behind a plan's items (VAN-3211): the items it is behind, and the one place it is fixed, by its key or by the change of this proposal that makes it. */
const CauseSchema = z.object({ cause: z.string().trim().min(1).max(120, tooLongError('cause', 'a cause is one line of at most 120 characters')), behind: z.array(z.string().min(1)).min(1).max(PLAN_MAX), fix: z.string().min(1), says: z.string().trim().min(1).max(200, tooLongError('says', 'says is one line of at most 200 characters')).optional() }).strict();
const RefreshSchema = z.object({ plan: z.string().min(1), read: z.array(z.string().min(1)).min(1).max(PLAN_MAX), causes: z.array(CauseSchema).max(10).default([]) }).strict();

const BlockSchema = z.object({ reason: z.string().min(1).max(4_000, tooLongError('reason', `a reason is at most 4000 characters`)), evidence: z.array(z.union([z.string().max(300), SupportSchema])).max(20).default([]), holds: z.string().trim().min(1).max(HOLDS_MAX, tooLongError('holds', `holds is one line of at most ${HOLDS_MAX} characters`)).optional(), refresh: RefreshSchema.optional(), changes: z.array(ChangeSchema).min(1).max(50) }).strict();

export type Change = z.infer<typeof ChangeSchema>;
export type Block = z.infer<typeof BlockSchema>;

/** An item a change of the proposal makes: a create, or one piece of a split, counted from 1. */
export interface Maker {
  readonly change: string;
  readonly piece?: number;
  readonly title: string;
}

/** The item a name stands for when an earlier change makes it: a create's id, or `<id>.<n>` for a split's piece; none for a name of anything else. */
export function makerOf(block: Block, name: string, before?: string): Maker | undefined {
  const [, id, n] = /^([a-z0-9][a-z0-9-]*)(?:\.(\d+))?$/.exec(name.trim()) ?? [];
  const at = block.changes.findIndex((c) => c.id === id);
  const c = block.changes[at];
  if (!c || (before !== undefined && at > block.changes.findIndex((x) => x.id === before))) return undefined;
  if (c.do === 'create') return n === undefined ? { change: c.id, title: c.title } : undefined;
  const piece = c.do === 'split' && n !== undefined ? c.into[Number(n) - 1] : undefined;
  return piece && { change: c.id, piece: Number(n), title: piece.title };
}

/** What a maker's item is called while the act that makes it runs: the name the proposal gives it. */
export const madeName = (m: Maker): string => (m.piece === undefined ? m.change : `${m.change}.${m.piece}`);

/** A body's `proposal` block. */
const BLOCK = /```proposal[^\n]*\n([\s\S]*?)\n```/;

/** The body with its `proposal` block's text changed. */
export const inBlock = (body: string, edit: (yaml: string) => string): string => body.replace(BLOCK, (whole, yaml: string) => whole.replace(yaml, () => edit(yaml)));

/** The changes a proposal's body holds, in its `proposal` block. */
export function parseProposal(body: string): Block {
  const m = BLOCK.exec(body);
  if (!m) throw badRequest('a proposal holds its changes in a ```proposal block: reason, evidence, and changes (guide#delegations-and-proposals)');
  let raw: unknown;
  try {
    raw = parse(m[1]!);
  } catch (err) {
    throw badRequest(`the proposal block does not parse: ${(err as Error).message}`);
  }
  if (Array.isArray((raw as { changes?: unknown } | null)?.changes) && (raw as { changes: unknown[] }).changes.some((c) => (c as { do?: unknown } | null)?.do === 'horizon')) throw badRequest(`a horizon is worked out, never set (VAN-3211): move work into a draft plan, or out of one, with do: plan (plan: <plan name or key>, or null for the backlog)`);
  const r = BlockSchema.safeParse(raw);
  if (!r.success) throw badRequest(`the proposal block: ${r.error.issues.map((i) => `${i.path.join('.') || 'block'} ${i.message}`).join('; ')}`);
  const ids = r.data.changes.map((c) => c.id);
  const twice = ids.find((id, i) => ids.indexOf(id) !== i);
  if (twice) throw badRequest(`change id ${twice} is used twice; each change has its own`);
  return r.data;
}

/** What a proposal asks of the person who approves it: how many changes, how many of them add an item, and what it holds up. */
export interface ProposalAsk {
  readonly changes: number;
  readonly adds: number;
  readonly holds?: string;
  /** The plan a refresh read. */
  readonly plan?: string;
  /** That plan by name, where it started by itself and the rest of it waits for the answer. */
  readonly starts?: string;
}

/** The changes a body holds; undefined for one that holds none, or whose block does not parse. */
export function blockIn(body: string): Block | undefined {
  const m = BLOCK.exec(body);
  if (!m) return undefined;
  try {
    return BlockSchema.safeParse(parse(m[1]!)).data;
  } catch {
    return undefined;
  }
}

/** A proposal's ask, read from its body; undefined for a body whose block does not parse, which its card explains when opened. */
export function proposalAsk(body: string): ProposalAsk | undefined {
  const b = blockIn(body);
  return b && { changes: b.changes.length, adds: b.changes.filter((c) => c.do === 'create').length, ...(b.holds ? { holds: b.holds } : {}), ...(b.refresh ? { plan: b.refresh.plan.trim().toUpperCase() } : {}) };
}

/** One change resolved against the plan now: the item it changes, or the kind a new item goes to. */
export interface Resolved {
  readonly change: Change;
  readonly target?: Found;
  readonly kind?: KindRow;
  /** A link's target, in the form the hub keeps; undefined for a link taken away that the item does not hold. */
  readonly linked?: string | undefined;
  /** A wait on an item this proposal makes. */
  readonly made?: Maker;
  /** The open plan a new item joins. */
  readonly joins?: { readonly key: string; readonly title: string };
  /** A drop's or a report's move: the state it goes to. */
  readonly to?: string;
  /** A report's proof, each in the form the hub keeps. */
  readonly proofs?: readonly string[];
  /** A drop's or a report's target, as the gate reads it (VAN-0007). */
  readonly ground?: Ground;
  /** A promote, a demote, a split, or a merge, resolved (VAN-0007). */
  readonly reshape?: Plan;
  /** A change of a space's setup, resolved (VAN-3179). */
  readonly setup?: SetupResolved;
  /** The words a stale page needs changed, read against the page (VAN-3047). */
  readonly page?: PageResolved;
  /** A plan change, resolved: the plan the item is in now, and the one it goes to, by its key or, made by this proposal, its change's id. */
  readonly planning?: { readonly from?: string; readonly to?: { readonly key?: string; readonly made?: string; readonly title: string } };
}

/** Whether a change closes the item it names: a drop, or a reshape that parks it. */
export const closes = (c: Change): boolean => ['drop', 'demote', 'split', 'merge'].includes(c.do);

/** A change that reshapes work, as the act it makes. */
function reshapeOf(c: Change): Reshape | undefined {
  switch (c.do) {
    case 'promote':
      return { do: 'promote', criterion: c.criterion, kind: c.kind };
    case 'demote':
      return { do: 'demote', note: c.note };
    case 'split':
      return { do: 'split', into: c.into, note: c.note };
    case 'merge':
      return { do: 'merge', into: c.into, note: c.note };
    default:
      return undefined;
  }
}

/** The parked state an item is dropped to: a move out of its state to a parked one, the one labelled drop first. */
export function dropMove(def: KindDef, item: Pick<ItemState, 'state' | 'key'>): string {
  const out = def.moves.filter((m) => m.from === item.state && stateOf(def, m.to)?.class === 'parked');
  const to = (out.find((m) => m.label === 'drop') ?? out[0])?.to;
  if (!to) throw badRequest(`${item.key}'s lifecycle draws no move from ${item.state} to a parked state, so it cannot be dropped`);
  return to;
}

/**
 * The done state a report moves an item to (VAN-3118): a move out of its
 * state into done that a person or an agent makes, the report-done one
 * first and an approval last. The gate judges it as the person who accepts.
 */
export function reportMove(def: KindDef, item: Pick<ItemState, 'state' | 'key'>): string {
  const out = def.moves.filter((m) => m.from === item.state && stateOf(def, m.to)?.class === 'done' && !(m.who ?? []).every((w) => w === 'proof'));
  const rank = (m: (typeof out)[number]): number => (m.approval ? 2 : /report/.test(m.label ?? '') ? 0 : 1);
  const to = [...out].sort((a, b) => rank(a) - rank(b))[0]?.to;
  if (!to) throw badRequest(`${item.key}'s lifecycle draws no move from ${item.state} into done that a person makes, so it cannot be reported done`);
  return to;
}

/** Resolves each change as the caller sees the plan; a change that names what is not there, or a value its kind refuses, is refused. */
export async function resolveProposal(ctx: AppContext, p: Principal, block: Block): Promise<Resolved[]> {
  const out: Resolved[] = [];
  for (const c of block.changes) out.push(await resolveChange(ctx, p, block, c));
  return out;
}

/** A change that cannot be made on the plan now, and why, in words with no change id. */
export interface Gone {
  readonly id: string;
  readonly why: string;
  /** The same in one short line for a person, where the hub has one. */
  readonly say?: string;
  /** The plan does not say it is over: the caller may not see what it names or make its move, or it changes a space's setup. */
  readonly unsure?: true;
}

/** A proposal read one change at a time: those that can still be made, and those that cannot. */
export interface Reading {
  readonly resolved: readonly Resolved[];
  readonly gone: readonly Gone[];
}

/** What the gate says of the move a drop or a report makes on its item as it stands, for the reader; none for any other change. */
export function closingGate(r: Resolved, s: ItemState, members: Members): GateAnswer | undefined {
  const c = r.change;
  if (c.do !== 'drop' && c.do !== 'report') return undefined;
  return checkMove(r.target!.kind.definition, s, r.to!, r.target!.caller, members, { note: c.do === 'drop' ? (c.note ?? 'dropped by a proposal') : c.note, ground: r.ground! });
}

/** A closing change the gate refuses, in full for an agent and in one line for a person. */
export function closingBar(r: Resolved, gate: Extract<GateAnswer, { ok: false }>): { readonly why: string; readonly say: string } {
  const drop = r.change.do === 'drop';
  const { key } = r.target!.item;
  return { why: `${key} cannot be ${drop ? 'dropped' : 'reported done'}: ${gate.why}`, say: `${key} can't be ${drop ? 'dropped' : 'marked done'}. ${gate.say}` };
}

/** Reads each change by itself, so one whose work has closed, or whose move the gate refuses its reader, never takes the rest with it. A fault of the hub is no reading, and is thrown. */
export async function readChanges(ctx: AppContext, p: Principal, block: Block): Promise<Reading> {
  const resolved: Resolved[] = [];
  const gone: Gone[] = [];
  const members = new Map<string, Members>();
  for (const c of block.changes) {
    try {
      const r = await resolveChange(ctx, p, block, c);
      if (c.do === 'drop' || c.do === 'report') {
        const kind = r.target!.kind;
        if (!members.has(kind.id)) members.set(kind.id, await membersOf(ctx.db, p.orgId, kind.definition));
        const gate = closingGate(r, r.target!.item, members.get(kind.id)!);
        if (gate && !gate.ok) {
          gone.push({ id: c.id, ...closingBar(r, gate), unsure: true });
          continue;
        }
      }
      resolved.push(r);
    } catch (err) {
      if (!(err instanceof HttpError) || err.status >= 500) throw err;
      const from = err.cause instanceof HttpError ? err.cause : err;
      const unsure = isSetup(c) || from.status === 403 || from.status === 404;
      gone.push({ id: c.id, why: err.message.replace(`change ${c.id}: `, ''), ...(unsure ? { unsure: true as const } : {}) });
    }
  }
  return { resolved, gone };
}

/** Whether a change says when or in what order its item is worked, which closed work no longer has. */
const plansWork = (c: Change): boolean => c.do === 'order' || (c.do === 'plan' && c.plan !== null && c.plan.trim().toLowerCase() !== 'none') || (c.do === 'link' && c.rel === 'waits-on' && !c.remove);

/** One change of a proposal, resolved against the plan now. */
async function resolveChange(ctx: AppContext, p: Principal, block: Block, c: Change): Promise<Resolved> {
  const refused = (why: string, cause?: HttpError): HttpError => Object.assign(badRequest(`change ${c.id}: ${why}`), cause ? { cause } : {});
  const named = (err: unknown): Promise<never> => Promise.reject(err instanceof HttpError ? refused(err.message, err) : err);
  if (c.do === 'create') {
    const kind = await kindNamed(ctx.db, p.orgId, c.kind);
    if (!kind) throw refused(`no kind ${c.kind}`);
    if (c.parent && isPlan(kind.definition)) throw refused('a plan is part of nothing');
    checkLabels(kind.definition, c.labels ?? {});
    const nested = c.parent && (await nestedUnder(ctx.db, kind.definition, c.labels ?? {}, (await findItem(ctx, p, c.parent)).item.id));
    if (nested) throw refused(nested);
    if (!c.plan) return { change: c, kind };
    if (isPlan(kind.definition)) throw refused('a plan holds work, never another plan');
    const plan = await planToArrange(ctx, p, c.plan).catch(named);
    return { change: c, kind, joins: { key: plan.item.key, title: plan.item.title } };
  }
  if (isSetup(c)) return { change: c, setup: await resolveSetup(ctx, p, c) };
  if (c.do === 'page') return { change: c, page: await resolvePageChange(ctx, p, c).catch(named) };
  if (c.do === 'arrange') return { change: c, target: await planToArrange(ctx, p, c.plan).catch(named) };
  const target = await findItem(ctx, p, c.item).catch(named);
  const def = target.kind.definition;
  // The value as the kind keeps it, such as an old size word on the scale's band (VAN-3174).
  if (c.do === 'label') return { change: { ...c, to: checkLabels(def, { [c.label]: c.to })[c.label] ?? null }, target };
  if (plansWork(c) && (target.item.class === 'done' || target.item.class === 'parked')) throw refused(`${target.item.key} is ${target.item.state}, which is closed; only open work is planned`);
  const act = reshapeOf(c);
  if (act) return { change: c, target, reshape: await planReshape(ctx, p, target, act).catch(named) };
  const made = c.do === 'link' && !c.remove ? makerOf(block, c.target, c.id) : undefined;
  if (made) {
    if (c.do === 'link' && c.rel !== 'waits-on') throw refused(`only waits-on names an item this proposal makes (${madeName(made)}); link it another way once it is filed`);
    const from = block.changes.find((x) => x.id === made.change);
    if (from?.do === 'split' && from.into[made.piece! - 1]!.links?.some((l) => l.rel === 'waits-on' && sameTarget(l.target, target.item.key))) throw refused(`${madeName(made)} keeps a wait on ${target.item.key}, so ${target.item.key} cannot wait on it: neither could start`);
    return { change: c, target, made };
  }
  if (c.do === 'link') {
    const linked = await (c.remove ? heldLink(ctx, p, target, c.rel as LinkRel, c.target) : linkTarget(ctx, p, target, c.rel as LinkRel, c.target)).catch(named);
    const nested = c.rel === 'part-of' && !c.remove && linked && (await nestedUnder(ctx.db, target.kind.definition, target.item.labels, linked, target.item.id));
    if (nested) throw refused(nested);
    return { change: c, target, linked };
  }
  if (c.do === 'plan') return { change: c, target, planning: await planningOf(ctx, p, block, c, target).catch(named) };
  if (c.do === 'drop') return { change: c, target, to: dropMove(def, target.item), ground: await groundOf(ctx, target.item) };
  if (c.do === 'report') {
    if (target.item.class === 'done') throw refused(`${target.item.key} is already done`);
    const proofs: string[] = [];
    for (const t of c.proof) proofs.push(await reportProof(ctx, p, target, t).catch((err: unknown) => Promise.reject(err instanceof HttpError ? refused(`proof ${t}: ${err.message}`, err) : err)));
    return { change: c, target, to: reportMove(def, target.item), proofs, ground: await groundOf(ctx, target.item) };
  }
  return { change: c, target };
}

/** Where a plan change moves its item: out of the plan it is in, into a plan that is open, or one an earlier change of the proposal makes. */
async function planningOf(ctx: AppContext, p: Principal, block: Block, c: Extract<Change, { do: 'plan' }>, target: Found): Promise<NonNullable<Resolved['planning']>> {
  const was = (await planPlace(ctx, p, target.item))?.plan;
  const from = was ? planName(was) : undefined;
  if (c.plan === null || c.plan.trim().toLowerCase() === 'none') return from ? { from } : {};
  const made = block.changes.findIndex((x) => x.id === c.plan);
  if (made >= 0) {
    const m = block.changes[made]!;
    if (m.do !== 'create' || made > block.changes.indexOf(c)) throw badRequest(`${c.plan} is not an earlier change that makes a plan; name a plan by its key, or make it first in this proposal: {"id": "${c.plan}", "do": "create", "kind": "<space>/plans", "title": "..."}`);
    const kind = await kindNamed(ctx.db, p.orgId, m.kind);
    if (!kind || !isPlan(kind.definition)) throw badRequest(`${c.plan} makes a ${m.kind} item, not a plan`);
    await refuseUnplannable(ctx.dbRead, target.kind.definition, target.item, c.plan);
    return { ...(from ? { from } : {}), to: { made: c.plan, title: m.title } };
  }
  const plan = await planNamed(ctx, p, c.plan, target.item.workspaceId);
  if (plan.item.class === 'done' || plan.item.class === 'parked') throw badRequest(`${planName(plan.item)} is closed and takes no work`);
  await refuseUnplannable(ctx.dbRead, target.kind.definition, target.item, plan.item.key);
  return { ...(from ? { from } : {}), to: { key: plan.item.key, title: plan.item.title } };
}

/**
 * A report's proof as the hub keeps it. A commit it cites is one the item
 * already holds, named by its hash or the first 7 or more characters of it:
 * the git connector linked it with the time it landed, so the report names
 * the evidence and adds no new claim.
 */
async function reportProof(ctx: AppContext, p: Principal, f: Found, t: string): Promise<string> {
  const named = namedCommit(t);
  if (!named) return linkTarget(ctx, p, f, 'proof', t);
  const held = f.item.links.find((l) => {
    const c = l.rel === 'proof' ? parseCommitTarget(l.target) : undefined;
    return c?.repository === named.repository && c.sha.startsWith(named.sha);
  });
  if (!held) throw badRequest(`${f.item.key} holds no commit ${named.repository}@${named.sha.slice(0, 8)}; a report cites a commit its item already holds, and a new commit is linked as proof first`);
  return held.target;
}

/** The items a proposal's text changes, once each change resolves against the plan now; a text that does not resolve is refused. */
export async function planOfProposal(ctx: AppContext, p: Principal, body: string): Promise<string[]> {
  const block = parseProposal(body);
  const resolved = await resolveProposal(ctx, p, block);
  if (!ctx.loose) for (const r of resolved) if (r.change.do === 'create' && r.kind) needsLabels(r.kind.definition, r.change.labels ?? {}, `change ${r.change.id}: a new ${r.kind.address} item`);
  await checkRefresh(ctx, p, block, resolved);
  await refuseNever(ctx, p, resolved);
  await findWebQuotes(ctx, p.orgId, undefined, block.evidence.filter((e) => typeof e !== 'string'));
  return changedIds(resolved);
}

/** The ids of the items a proposal changes. */
export const changedIds = (r: readonly Resolved[]): string[] => [...new Set(r.flatMap((x) => [...(x.target ? [x.target.item.id] : []), ...(x.reshape?.also.map((a) => a.f.item.id) ?? [])]))];

const value = (v: LabelValue | null | undefined): string => (v === undefined || v === null ? 'none' : String(v));
const placeText = (p: Place): string => (p === 'first' || p === 'last' ? `${p} in its list` : 'before' in p ? `before ${p.before}` : `after ${p.after}`);

/** One change as a line of the diff against the plan now. */
export function changeLine(r: Resolved): string {
  const c = r.change;
  if (isSetup(c)) return r.setup?.line ?? `${c.id}  ${c.space}: a change of its setup`;
  if (c.do === 'page') return pageChangeLine(c.id, r.page!);
  if (c.do === 'create') return `${c.id}  new ${c.kind.toUpperCase()} item: ${c.title}${c.labels && Object.keys(c.labels).length ? ` (${Object.entries(c.labels).map(([k, v]) => `${k} ${v}`).join(', ')})` : ''}${c.parent ? `, part of ${c.parent}` : ''}${r.joins ? `, in ${r.joins.key} (${r.joins.title})` : ''}`;
  const s = r.target!.item;
  const same = (a: LabelValue | null | undefined, b: LabelValue | null): string => (value(a) === value(b) ? ' (already so)' : '');
  switch (c.do) {
    case 'label':
      return `${c.id}  ${s.key} ${c.label}: ${value(s.labels[c.label])} → ${value(c.to)}${same(s.labels[c.label], c.to)}`;
    case 'order':
      return `${c.id}  ${s.key} placed ${placeText(c.place)}`;
    case 'plan': {
      const to = r.planning?.to;
      const into = to ? `${to.key ?? `the plan ${to.made} makes`} (${to.title})` : 'no plan';
      return `${c.id}  ${s.key} plan: ${r.planning?.from ?? 'none'} → ${into}${c.place ? `, ${typeof c.place === 'string' ? c.place : 'before' in c.place ? `before ${c.place.before}` : `after ${c.place.after}`}` : ''}${c.why ? `: ${c.why}` : ''}`;
    }
    case 'arrange':
      return `${c.id}  ${s.key} order: ${c.items.map((k) => k.trim().toUpperCase()).join(', ')}${c.why ? `: ${c.why}` : ''}`;
    case 'link':
      return `${c.id}  ${s.key} ${c.remove ? 'no longer ' : ''}${c.rel} ${r.made ? `the item ${c.target} makes (${r.made.title})` : c.target}${c.why ? `: ${c.why}` : ''}`;
    case 'drop':
      return `${c.id}  ${s.key} dropped: ${s.state} → ${r.to}${c.note ? ` (${c.note.split('\n')[0]!.slice(0, 120)})` : ''}`;
    case 'promote':
      return `${c.id}  ${s.key} criterion ${c.criterion} becomes a part of it`;
    case 'demote':
      return `${c.id}  ${s.key} becomes a criterion of ${r.reshape?.also[0]?.f.item.key ?? 'its parent'}, and is dropped`;
    case 'split':
      return `${c.id}  ${s.key} splits into ${c.into.length}: ${c.into.map((x) => x.title).join('; ')}`;
    case 'merge':
      return `${c.id}  ${s.key} merges into ${c.into.toUpperCase()}, and is dropped`;
    case 'report':
      return `${c.id}  ${s.key} reported done: ${s.state} → ${r.to} (${c.note.split('\n')[0]!.slice(0, 120)})${c.proof.length ? `, proof ${c.proof.join(', ')}` : ''}`;
  }
}

/** The event types that change an item's place in the plan; only these can make a change stale. */
const PLAN_EVENTS = ['changed', 'moved', 'placed', 'planned', 'linked', 'unlinked', 'assigned', 'scoped', 'erased'];

/** The plan a proposal was made against: its last `against` event. */
export async function againstOf(db: Db, proposalId: string): Promise<Readonly<Record<string, number>>> {
  return (await maybe<{ data: { items: Record<string, number> } }>(db, "select data from item_events where item_id = $1 and type = 'against' order by position desc limit 1", [proposalId]))?.data.items ?? {};
}

const sameTarget = (a: string, b: string): boolean => a === b || a.toUpperCase() === b.trim().toUpperCase();

/** Whether a later event on an item moves what a change reads there (VAN-3177): a label its value, an order its place, a link that link, a reshape the item's state and body. */
function reads(r: Resolved, e: EventData): boolean {
  if (e.type === 'erased') return true;
  const label = (name: string): boolean => e.type === 'changed' && !!e.labels && name in e.labels;
  const c = r.change;
  switch (c.do) {
    case 'create':
    case 'arrange':
    case 'page':
      return false;
    case 'label':
      return label(c.label);
    case 'order':
      return e.type === 'placed';
    case 'plan':
      return e.type === 'planned' || e.type === 'moved';
    case 'link':
      return (e.type === 'linked' || e.type === 'unlinked') && e.rel === c.rel && (sameTarget(e.target, c.target) || (!!r.linked && e.target === r.linked));
    default:
      return e.type === 'moved' || (e.type === 'changed' && e.bodyId !== undefined);
  }
}

/** A reshape's other items read their state and body. */
const shaken = (e: EventData): boolean => e.type === 'erased' || e.type === 'moved' || (e.type === 'changed' && e.bodyId !== undefined);

/** The keys of the items where what a change reads moved after the plan the proposal was made against. */
export async function staleKeys(db: Db, against: Readonly<Record<string, number>>, resolved: readonly Resolved[]): Promise<string[]> {
  const byItem = new Map<string, { key: string; tests: ((e: EventData) => boolean)[] }>();
  const add = (id: string, key: string, t: (e: EventData) => boolean): void => {
    const at = byItem.get(id) ?? { key, tests: [] };
    at.tests.push(t);
    byItem.set(id, at);
  };
  for (const r of resolved) {
    if (r.target) add(r.target.item.id, r.target.item.key, (e) => reads(r, e));
    for (const a of r.reshape?.also ?? []) add(a.f.item.id, a.f.item.key, shaken);
  }
  const out: string[] = [];
  for (const [id, { key, tests }] of byItem) {
    const at = against[id];
    if (at === undefined) {
      out.push(key);
      continue;
    }
    const later = await db.query<{ type: EventData['type']; data: object }>('select type, data from item_events where item_id = $1 and type = any($2::text[]) and position > $3 order by position', [id, PLAN_EVENTS, at]);
    if (later.some((x) => tests.some((t) => t({ ...x.data, type: x.type } as EventData)))) out.push(key);
  }
  return out;
}

/**
 * Why each change of a refresh is left out as its person applies it: the
 * changes were weighed as the items stood, and one whose item started,
 * closed, or was written again since is not made (VAN-3211). By change id;
 * a wait on a piece of work that is left out goes with it.
 */
export async function movedSince(db: Db, against: Readonly<Record<string, number>>, resolved: readonly Resolved[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const seen = new Map<string, readonly { readonly type: EventData['type']; readonly data: object }[]>();
  for (const r of resolved) {
    const items = r.change.do === 'arrange' ? [] : [...(r.target ? [r.target.item] : []), ...(r.reshape?.also.map((a) => a.f.item) ?? [])];
    for (const s of items) {
      const at = against[s.id];
      if (at === undefined) continue;
      if (!seen.has(s.id)) seen.set(s.id, await db.query<{ type: EventData['type']; data: object }>('select type, data from item_events where item_id = $1 and type = any($2::text[]) and position > $3 order by position', [s.id, PLAN_EVENTS, at]));
      const later = seen.get(s.id)!.map((x) => ({ ...x.data, type: x.type }) as EventData);
      const moved = later.some((e) => e.type === 'moved');
      const word = moved ? (s.class === 'in-progress' ? 'started' : s.class === 'done' || s.class === 'parked' ? 'closed' : 'moved') : later.some((e) => shaken(e) || (e.type === 'changed' && e.title !== undefined) || (s === r.target?.item && reads(r, e))) ? 'changed' : undefined;
      if (word) out.set(r.change.id, `${s.key} ${word} since the check`);
    }
    if (r.made && out.has(r.made.change)) out.set(r.change.id, out.get(r.made.change)!);
  }
  return out;
}

/** A proposal read against the plan now. */
export interface ProposalView {
  readonly reason: string;
  readonly evidence: readonly string[];
  readonly changes: readonly { readonly id: string; readonly line: string }[];
  /** Each change drawn on what it changes, for a person (VAN-5017). */
  readonly cards: readonly ChangeCard[];
  /** The changes that cannot be made any more, each with why; accepting leaves them out. None once it is answered: work that closed since says nothing of what was accepted. */
  readonly gone: readonly Gone[];
  /** The items where what a change reads moved since it was made; its owner accepts it as it reads now. */
  readonly stale: readonly string[];
  /** What each lens reads in it: the milestones before and after, and a forecast once one joins. */
  readonly lenses: readonly { readonly name: string; readonly lines: readonly string[] }[];
}

/** A proposal's diff, as the caller sees the plan; each change that can no longer be made says why in place of its line. One already answered says what it asked: its changes were made, or declined, on the plan of that day. */
export async function proposalView(ctx: AppContext, p: Principal, item: ItemState, body: string, lenses: readonly Lens[] = proposalLenses): Promise<ProposalView> {
  let block: Block;
  try {
    block = parseProposal(body);
  } catch (err) {
    return { reason: '', evidence: [], changes: [{ id: '-', line: `its changes do not read: ${(err as Error).message}` }], cards: [], gone: [], stale: [], lenses: [] };
  }
  const { resolved, gone } = await readChanges(ctx, p, block);
  const waits = item.class === 'not-started';
  const asked = (id: string): string => {
    const c = block.changes.find((x) => x.id === id)!;
    return 'item' in c && c.item ? `${c.do} ${c.item}` : c.do;
  };
  const goneLine = (g: Gone): string => (waits ? `${g.id}  left out, it can no longer be made: ${g.why}` : `${g.id}  ${asked(g.id)}, as it was proposed; the plan moved on since: ${g.why}`);
  const stale = waits ? await staleKeys(ctx.db, await againstOf(ctx.db, item.id), resolved) : [];
  const read: { name: string; lines: string[] }[] = [];
  for (const l of lenses) {
    const lines = await l.read(ctx, resolved);
    if (lines.length) read.push({ name: l.name, lines });
  }
  return { reason: block.reason, evidence: block.evidence.map(evidenceText), changes: [...resolved.map((r) => ({ id: r.change.id, line: changeLine(r) })), ...gone.map((g) => ({ id: g.id, line: goneLine(g) }))], cards: resolved.map(changeCard), gone: waits ? gone : [], stale, lenses: read };
}

/** A proposal's diff as text, for an agent: its reason, each change, what the lenses read, and how to answer it. */
export function proposalText(key: string, v: ProposalView, open: boolean): string {
  const lines = [`${key} proposes ${v.changes.length} change${v.changes.length === 1 ? '' : 's'} to the plan as it stands now`, ...(v.reason ? [`reason: ${v.reason.split('\n')[0]}`] : []), ...(v.evidence.length ? [`evidence: ${v.evidence.join(', ')}`] : []), ...v.changes.map((c) => `  ${c.line}`)];
  for (const l of v.lenses) lines.push(`${l.name}:`, ...l.lines.map((x) => `  ${x}`));
  if (v.stale.length) lines.push(`stale: ${v.stale.join(', ')} moved since it was proposed; each change above reads against the plan now, and its owner accepts it as it reads, or declines it (VAN-3177)`);
  else if (open && !v.cards.length) lines.push('nothing in it is left to accept, so it asks its owner nothing');
  else if (open) lines.push(`its owner answers: vantage_item {"actions":[{"item":"${key}","accept":true}]}, or "accept":["${v.changes[0]?.id ?? 'c1'}"] for some, or {"item":"${key}","move":"declined","note":"why"}`);
  return lines.join('\n');
}

/** A proposal on its card, in one line. */
export function proposalSummary(key: string, v: ProposalView): string {
  return `${v.changes.length} change${v.changes.length === 1 ? '' : 's'}${v.stale.length ? `, stale: ${v.stale.join(', ')} moved since` : ''}; vantage_read ${key}#diff`;
}
