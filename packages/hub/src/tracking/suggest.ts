/**
 * A suggestion for a move (VANR-391, VAN-3134): what a job, or anyone who
 * writes the workspace, proposes for a decision a person makes, such as
 * accepting a request into the roadmap: a value for each need of the move,
 * each with one line of why, the note that carries its analysis and pick,
 * and the item it may repeat. It changes
 * nothing on the item. It is a `suggested` event, so its history says who
 * proposed what, and it stands while the item is in the state it was made
 * in, until a newer one replaces it. A card that asks for the move's needs
 * shows it as values filled in (`desk/needs.ts`), and the person changes
 * any of them or sends the move as it is. Because it changes nothing, it is
 * the work act under any delegation: a job that may not triage suggests.
 * Suggestions on requests that share one need carry the set they are part
 * of (`request-set.ts`), and the Inbox shows them as one card.
 */
import { tooLong } from '@vantage/model/too-long';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { newestEvent } from './newest-event.ts';
import { badRequest } from '../http.ts';
import { personLabels } from '../auth/people.ts';
import { agentLabels } from '../auth/agents.ts';
import { findItem, requireAuthor } from './access.ts';
import { jobHere, membersOf, namedBy, shapedMoves } from './gate.ts';
import { checkScope, ownerOf } from './owner.ts';
import type { ItemState, LabelValue } from './state.ts';
import { commit, repeat, type WriteAnswer } from './write.ts';
import type { KindDef } from './kinds.ts';
import { checkLabels } from './label-check.ts';
import { suggestionText } from './event-text.ts';
import { othersIn, setFrom, type SetInput } from './request-set.ts';
import type { RequestSet } from './request-set-shape.ts';
import { keepTitles } from '../writing/title.ts';

/** One line of why, for each value. */
export const WHY_MAX = 300;
/** The note a move needs, written for the person who decides: the agent's analysis and its pick (VAN-3134). */
export const NOTE_MAX = 4000;
/** What the job would need to know, for a value it could not choose. */
export const UNSURE_MAX = 600;

export interface SuggestInput {
  /** The move, by its label or the state it reaches. */
  readonly move: string;
  /** A value for each need, named as the kind names it: `owner`, `scope`, `label:<name>`, `link:<rel>`, `work`. */
  readonly values?: Readonly<Record<string, string>> | undefined;
  /** One line of why for each value, by the same names. */
  readonly why?: Readonly<Record<string, string>> | undefined;
  /** An item of the same kind it looks like a repeat of. */
  readonly duplicate?: string | undefined;
  /** For a need it could not fill: what it would need to know. */
  readonly unsure?: string | undefined;
  /** The requests it shares one need with: the need and the work, said once, or the request whose set it joins. */
  readonly set?: SetInput | undefined;
}

/** A suggestion that stands, as the card and the text read it. */
export interface Suggestion {
  readonly to: string;
  readonly values: Readonly<Record<string, LabelValue>>;
  readonly why: Readonly<Record<string, string>>;
  readonly duplicate?: string;
  readonly unsure?: string;
  readonly set?: RequestSet;
  readonly by: string;
  readonly at: string;
}

type Data = { readonly from: string; readonly to: string } & Pick<Suggestion, 'values' | 'why' | 'duplicate' | 'unsure' | 'set'>;

/** The values a suggestion may fill: each need a move names, alternatives on their own, and a note, which every move takes. */
const needNames = (needs: readonly string[] | undefined): string[] => [...new Set([...(needs ?? []).flatMap((n) => n.split('|')), 'note'])];

/** One value, as the need takes it, or a refusal that says what it takes. */
async function valueOf(ctx: AppContext, p: Principal, def: KindDef, workspaceId: string, need: string, v: string): Promise<LabelValue> {
  if (need === 'owner') {
    const o = await ownerOf(ctx.db, p, v);
    if (o.kind !== 'user' || v === 'me') throw badRequest('a suggested owner is a person, by email');
    return v.trim().toLowerCase();
  }
  if (need === 'note') {
    if (!v.trim()) throw badRequest(`a suggested note is the analysis and the pick, at most ${NOTE_MAX} characters`);
    if (v.length > NOTE_MAX) throw badRequest(tooLong('note', v.length, `a suggested note is the analysis and the pick, at most ${NOTE_MAX} characters`));
    return v.trim();
  }
  if (need === 'scope') return checkScope(ctx.db, p.orgId, v);
  if (need.startsWith('label:')) {
    const l = def.labels.find((x) => x.name === need.slice(6));
    if (!l) throw badRequest(`the kind has no label ${need.slice(6)}`);
    if (l.several) return checkLabels(def, { [l.name]: v })[l.name] ?? '';
    if (l.type === 'choice' && !l.choices?.includes(v)) throw badRequest(`${l.name} is one of ${l.choices?.join(', ')}`);
    if (l.type !== 'number' && l.type !== 'money') return v;
    if (v.trim() === '' || !Number.isFinite(Number(v))) throw badRequest(`${l.name} is a number`);
    return Number(v);
  }
  if (need.startsWith('link:')) return keyIn(ctx.db, workspaceId, v, need);
  // The work a request becomes (VAN-3155): work that exists, in any space, or a ticket its connector reads.
  if (need === 'work') return /^ticket:\S+#\S+$/.test(v.trim()) ? v.trim() : keyIn(ctx.db, { org: p.orgId }, v, need);
  throw badRequest(`${need} is not a value a suggestion fills; it fills note, owner, scope, label:<name>, link:<rel>, and work`);
}

/** An item's key in the workspace, or a refusal that names it. */
/** The item a key names, in one space or anywhere in the organization. */
async function keyIn(db: Db, where: string | { readonly org: string }, key: string, what: string): Promise<string> {
  const [sql, at] = typeof where === 'string' ? ['i.workspace_id = $1', 'this space'] : ['i.org_id = $1', 'the hub'];
  const row = await maybe<{ key: string }>(db, `select i.key from item_keys x join items i on i.id = x.item_id where ${sql} and x.org_id = i.org_id and x.key = $2`, [typeof where === 'string' ? where : where.org, key.trim().toUpperCase()]);
  if (!row) throw badRequest(`${what}: no item ${key} in ${at}`);
  return row.key;
}

/** Proposes the values a move needs, with why, and the item it may repeat. Changes nothing on the item. */
export async function suggest(ctx: AppContext, p: Principal, ref: string, input: SuggestInput, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findItem(ctx, p, ref);
  requireAuthor(f);
  const def = f.kind.definition;
  const s = f.item;
  const here = shapedMoves(def, f.caller).filter((m) => m.from === s.state && jobHere(m, f.caller));
  const move = here.find((m) => m.label === input.move || m.to === input.move);
  const open = here.map((m) => m.label ?? m.to);
  if (!move) throw badRequest(`${s.key} has no move ${input.move} from ${s.state}; from there: ${open.join(', ') || 'none'}`);
  const needs = needNames(move.needs);
  const values: Record<string, LabelValue> = {};
  for (const [need, v] of Object.entries(input.values ?? {})) {
    if (!needs.includes(need)) throw badRequest(`${move.label ?? move.to} takes ${needs.join(', ')}; ${need} is not one of them`);
    values[need] = await valueOf(ctx, p, def, s.workspaceId, need, v);
  }
  const why: Record<string, string> = {};
  for (const need of Object.keys(values)) {
    const w = input.why?.[need]?.trim();
    if (!w) throw badRequest(`each value says why in one line: why.${need}`);
    if (w.length > WHY_MAX) throw badRequest(tooLong('why', w.length, `why.${need} is one line, at most ${WHY_MAX} characters`));
    why[need] = w;
  }
  // New work a set becomes is filed under this title, so it is read as any title an agent writes is.
  const fresh = input.set?.new;
  const asSet = fresh ? { ...input.set, new: { ...fresh, title: (await keepTitles(ctx, p, [fresh.title], 'change', input.set?.need)).titles[0] ?? fresh.title } } : input.set;
  const set = asSet ? await setFrom(ctx.db, s, asSet, async (v) => String(await valueOf(ctx, p, def, s.workspaceId, 'work', v))) : undefined;
  if (set && needs.includes('work')) {
    // One need, one piece of work: a pick that becomes work takes the set's.
    if (!set.work) throw badRequest(`${move.label ?? move.to} takes the work the set shares: name it once on the set, with work (an item that exists) or new (its title and kind)`);
    if (values['work'] !== undefined && values['work'] !== set.work) throw badRequest(`the set's work is ${set.work}, and values.work names ${values['work']}; leave values.work out, or suggest ${s.key} apart from the set`);
    values['work'] = set.work;
    why['work'] ??= set.need;
  }
  const stray = Object.keys(input.why ?? {}).filter((k) => !(k in values));
  if (stray.length) throw badRequest(`why names ${stray.join(', ')}, which has no value`);
  const duplicate = input.duplicate ? await keyIn(ctx.db, s.workspaceId, input.duplicate, 'duplicate') : undefined;
  if (duplicate === s.key) throw badRequest('an item is not a duplicate of itself');
  const unsure = input.unsure?.trim();
  if (unsure && unsure.length > UNSURE_MAX) throw badRequest(tooLong('text', unsure.length, `unsure is at most ${UNSURE_MAX} characters`));
  if (!Object.keys(values).length && !duplicate && !unsure && !set) throw badRequest('a suggestion fills a value, names a duplicate, or says what it is unsure of');
  const data: Data = { from: s.state, to: move.to, values, why, ...(duplicate ? { duplicate } : {}), ...(unsure ? { unsure } : {}), ...(set ? { set } : {}) };
  const others = set ? await othersIn(ctx.db, s, set.id) : [];
  const members = await membersOf(ctx.db, p.orgId, def);
  return commit({ ctx, p, key }, s.id, async () => ({
    events: [{ id: s.id, data: { type: 'suggested', ...data } }],
    line: `suggested for ${s.key}'s ${move.label ?? move.to}: ${suggestionText(data)}${set ? (others.length ? `; in one set with ${others.join(', ')}` : '; the first of its set: each other request joins with "set": {"with": "' + s.key + '"}') : ''}; it changes nothing, and stands until the item moves`,
    key: s.key,
    named: (x: ItemState) => namedBy(def, x, members),
  }));
}

/** The suggestion that stands on an item: the newest one, made in the state the item is in. */
export async function suggestionOn(db: Db, item: Pick<ItemState, 'id' | 'state'>): Promise<Suggestion | undefined> {
  const row = await newestEvent<{ data: Data; actor_id: string | null; agent_id: string | null; at: Date }>(db, 'suggested', item.id);
  if (!row || row.data.from !== item.state) return undefined;
  const by = row.agent_id ? ((await agentLabels(db, [row.agent_id])).get(row.agent_id) ?? 'an agent') : row.actor_id ? ((await personLabels(db, [row.actor_id])).get(row.actor_id) ?? 'someone') : 'the hub';
  const d = row.data;
  return { to: d.to, values: d.values, why: d.why, ...(d.duplicate ? { duplicate: d.duplicate } : {}), ...(d.unsure ? { unsure: d.unsure } : {}), ...(d.set ? { set: d.set } : {}), by, at: row.at.toISOString() };
}

/** The card's line for the suggestion that stands, when one does. */
export async function suggestedOf(db: Db, item: Pick<ItemState, 'id' | 'state'>): Promise<{ suggested?: string }> {
  const g = await suggestionOn(db, item);
  return g ? { suggested: `${suggestionText(g)}, for the move to ${g.to}, by ${g.by} (${item.state} until it moves)` } : {};
}
