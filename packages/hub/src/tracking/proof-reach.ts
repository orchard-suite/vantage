/**
 * How far an item's code has got, and how that sits beside where people
 * put the item (VAN-3170 points 3 and 4). Kept on the item as its proof
 * changes, on a kind whose proof only shows, so a card and a page read one
 * value. Where the kind draws a delivery path it is the furthest stage
 * that carries every commit; elsewhere it is released, or landed.
 */
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { dayOf } from '../day.ts';
import { stageReached } from './evidence.ts';
import type { namedBy } from './gate.ts';
import { stateOf, type KindDef } from './kinds.ts';
import { notGreen } from './proof-check.ts';
import { showsProof } from './proof-shows.ts';
import type { Reached } from './reached-shape.ts';
import type { ItemState } from './state.ts';
import { append, HUB } from './store.ts';
import { evidenceContext, type Proof } from './worked.ts';

/** Whether a commit says the item is done; one from before the item was last opened again says nothing. */
export async function closedByCommit(db: Db, def: Pick<KindDef, 'states'>, itemId: string): Promise<boolean> {
  const done = def.states.filter((s) => s.class === 'done').map((s) => s.id);
  return !!(await maybe(
    db,
    `select 1 as x from item_events c where c.item_id = $1 and c.type = 'linked' and c.data ->> 'closes' = 'true'
        and c.position > coalesce((select max(m.position) from item_events m where m.item_id = $1 and m.type = 'moved' and m.data ->> 'from' = any($2::text[]) and not m.data ->> 'to' = any($2::text[])), 0) limit 1`,
    [itemId, done],
  ));
}

const newest = (times: readonly string[]): string => times.map((t) => new Date(t).toISOString()).sort().at(-1)!;

/** How far the item's commits have got now; null while none has landed. */
export async function reachOf(db: Db, orgId: string, def: KindDef, itemId: string, proof: Proof): Promise<Reached | null> {
  const { commits, releases } = proof;
  if (!commits.length) return null;
  const closed = (await closedByCommit(db, def, itemId)) ? { closed: true as const } : {};
  const stages = def.states.filter((s) => s.evidence?.length);
  const ctx = stages.length ? await evidenceContext(db, orgId, commits) : undefined;
  for (const s of [...stages].reverse()) {
    const at = stageReached(s.evidence!, commits, proof, ctx!);
    if (at) return { stage: s.id, class: s.class === 'done' ? 'done' : 'in-progress', at: newest([at]), ...closed };
  }
  const landed = { class: 'in-progress' as const, at: newest(commits.map((c) => c.at)), ...closed };
  if (stages.length) return landed;
  const carried = commits.map((c) => releases.filter((r) => r.repository === c.repository && r.sha === c.sha).map((r) => r.at).sort()[0]);
  if (carried.every((at) => at !== undefined)) return { ...landed, class: 'done', at: newest(carried) };
  return (await notGreen(db, orgId, proof)).length ? landed : { ...landed, ends: true };
}

/** Keeps how far the item's code has got, by an event when it changed. A done item's code is never taken back a stage by a later commit, as its state is not (VAN-3130). */
export async function keepReach(tx: Db, orgId: string, def: KindDef, s: ItemState, proof: Proof, namer: () => Promise<(x: ItemState) => ReturnType<typeof namedBy>>): Promise<ItemState> {
  const reach = await reachOf(tx, orgId, def, s.id, proof);
  const was = s.reached;
  if (was && reach && was.stage === reach.stage && was.class === reach.class && was.at === reach.at && was.ends === reach.ends && was.closed === reach.closed) return s;
  if (!was && !reach) return s;
  if (s.class === 'done' && was && reach && rankOf(def, was) > rankOf(def, reach)) return s;
  return append(tx, { orgId, itemId: s.id, before: s, data: { type: 'reached', reach }, actor: HUB, key: undefined, answer: `${s.key}: its code is ${reach ? reachWords(def, reach).toLowerCase() : 'no longer there'}`, named: await namer() });
}

/** A reach's place among the others: landed, then each stage in the order drawn, then released. */
function rankOf(def: Pick<KindDef, 'states'>, r: Reached): number {
  if (r.stage) return 1 + def.states.findIndex((s) => s.id === r.stage);
  return r.class === 'done' ? def.states.length + 1 : 0;
}

/** How far the code has got, as a person reads it: the stage's own words, or Released or Landed where the kind draws no path. */
export function reachWords(def: Pick<KindDef, 'states'>, r: Pick<Reached, 'stage' | 'class'>): string {
  return (r.stage && def.states.find((s) => s.id === r.stage)?.text) || (r.class === 'done' ? 'Released' : 'Landed');
}

/** How an item stands beside its proof: its code is ahead of it, it is ahead of its code, or it is done and nothing shows for it. */
export type Gap = 'behind' | 'ahead' | 'bare';

/** What an item says of its code beside its own state: how far it got, since when, and whether the item stands behind or ahead of it. */
export interface CodeAt {
  readonly text: string;
  readonly at: string;
  readonly gap?: Extract<Gap, 'behind' | 'ahead'>;
}

/** An item's code on a kind whose proof only shows; nothing where proof moves the item, or no code of its has landed. */
export function codeAt(def: KindDef, s: Pick<ItemState, 'state' | 'class' | 'reached'>): { readonly code?: CodeAt } {
  if (!showsProof(def) || !s.reached) return {};
  const gap = gapOf(def, s, true);
  return { code: { text: reachWords(def, s.reached), at: s.reached.at, ...(gap && gap !== 'bare' ? { gap } : {}) } };
}

/** Whether an item of a kind whose proof only shows names any: its card then says what that proof is. */
export const namesProof = (def: Pick<KindDef, 'proof'>, s: Pick<ItemState, 'links'>): boolean => showsProof(def) && s.links.some((l) => l.rel === 'proof');

/** What an item says of its code, in one line for an agent. */
export const codeLine = (c: CodeAt): string => `${c.text} since ${dayOf(c.at)}${c.gap === 'behind' ? '; the item is behind it' : c.gap === 'ahead' ? '; the item is ahead of it' : ''}. Its people move this item, never its code (VAN-3170)`;

const RANK = { parked: -1, 'not-started': 0, 'in-progress': 1, done: 2 } as const;

/**
 * The gap between where people put an item and what its proof says, or
 * nothing while they agree. Code that landed on work nobody started, code
 * at a later stage than the item, and work that is done with its code
 * still on the way are gaps. A parked item, and one set aside, has none:
 * somebody chose that.
 */
export function gapOf(def: KindDef, s: Pick<ItemState, 'state' | 'class' | 'reached'>, commits: boolean): Gap | undefined {
  const at = stateOf(def, s.state);
  if (s.class === 'parked' || !at || at.aside) return undefined;
  if (!commits) return s.class === 'done' ? 'bare' : undefined;
  const r = s.reached;
  if (!r) return undefined;
  if (RANK[r.class] > RANK[s.class]) return 'behind';
  const place = (id: string): number => def.states.findIndex((x) => x.id === id);
  if (r.stage && s.class === r.class && place(r.stage) > place(s.state)) return 'behind';
  if (r.ends) return r.closed && s.class === 'in-progress' ? 'behind' : undefined;
  if (s.class === 'done' && r.class !== 'done') return 'ahead';
  const staged = !!at.evidence?.length;
  return staged && s.class === r.class && place(s.state) > (r.stage ? place(r.stage) : -1) ? 'ahead' : undefined;
}
