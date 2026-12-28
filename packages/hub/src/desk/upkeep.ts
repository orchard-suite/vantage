/**
 * Upkeep (VAN-5044 point 3): what the hub found for a person to tidy,
 * kept apart from what waits on them. Each kind of upkeep is one batch:
 * a sentence that counts it, and one act that clears every row of it in
 * one call. Upkeep never reaches the Inbox badge.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { badRequest } from '../http.ts';
import { findItem } from '../tracking/access.ts';
import { classOf } from '../tracking/kinds.ts';
import { membersOf, openMoves } from '../tracking/gate.ts';
import { move, release } from '../tracking/write.ts';
import { CLOSED_AS_SHIPPED, closeMove } from './closes.ts';
import { snooze } from './snooze.ts';
import { readDesk } from './read.ts';
import type { DeskRow, RowForm } from './queue.ts';

/** The forms upkeep holds, in the order a person meets them: what frees work first. */
export const UPKEEP_FORMS = ['freed', 'orphan', 'stopped', 'insight', 'due'] as const satisfies readonly RowForm[];
export type UpkeepForm = (typeof UPKEEP_FORMS)[number];

export const isUpkeepForm = (f: string): f is UpkeepForm => (UPKEEP_FORMS as readonly string[]).includes(f);

/** One batch: how many, the sentence that says what they are, a line of keys, and the act that clears them all. */
export interface UpkeepBatch {
  readonly form: UpkeepForm;
  readonly n: number;
  readonly title: string;
  readonly line: string;
  readonly act: string;
  /** What the act does, beside its button (VAN-5039). */
  readonly result: string;
  readonly keys: readonly string[];
  /** Each key with the Inbox row that opens its card; a key a row stands for with others opens that row. */
  readonly cards: readonly { readonly key: string; readonly open: string }[];
}

const WORDS: Record<UpkeepForm, { title: (n: number) => string; act: (n: number) => string; result: string }> = {
  freed: { title: (n) => (n === 1 ? 'is free to start' : 'are free to start'), act: (n) => (n === 1 ? 'Start it' : `Start all ${n}`), result: 'what they waited on is done, so each moves to its first step' },
  orphan: { title: () => 'shipped, and nobody closed them', act: (n) => (n === 1 ? 'Close it' : `Close all ${n}`), result: 'each is reported done' },
  stopped: { title: (n) => (n === 1 ? 'agent stopped before it finished' : 'agents stopped before they finished'), act: (n) => (n === 1 ? 'Give it back' : `Give all ${n} back`), result: 'each goes back for another agent to take up' },
  insight: { title: (n) => (n === 1 ? 'thing Vantage noticed' : 'things Vantage noticed'), act: (n) => (n === 1 ? 'Nothing to do' : `Dismiss all ${n}`), result: 'never raised again for the same facts' },
  due: { title: () => 'due soon', act: (n) => (n === 1 ? 'Snooze it' : `Snooze all ${n}`), result: 'back tomorrow' },
};

/** A line of keys: the first three, then how many more. */
function keyLine(keys: readonly string[]): string {
  if (keys.length <= 3) return keys.join(', ');
  return `${keys.slice(0, 3).join(', ')}, and ${keys.length - 3} more`;
}

/** Whether a batch's act can clear the row: shipped work with no close of the reader's stays a card of its own. */
const clears = (r: DeskRow, form: string): boolean => r.form === form && (form !== 'orphan' || r.closes === true);

/** The upkeep rows as batches, one per form, in UPKEEP_FORMS order; pure, so the Inbox in the browser draws the same. */
export function upkeepBatches(rows: readonly DeskRow[]): UpkeepBatch[] {
  return UPKEEP_FORMS.flatMap((form) => {
    // What came free sits in Start, and its batch starts them all; every other form is upkeep's own.
    const of = rows.filter((r) => clears(r, form));
    if (!of.length) return [];
    const w = WORDS[form];
    // A row that stands for several findings counts each, so the act names what it clears.
    const cards = of.flatMap((r) => [r.key, ...(r.more ?? [])].map((key) => ({ key, open: r.id })));
    const keys = cards.map((c) => c.key);
    return [{ form, n: keys.length, title: w.title(keys.length), line: keyLine(keys), act: w.act(keys.length), result: w.result, keys, cards }];
  });
}

/** What one batch did: how many cleared, and a line for each that would not. */
export interface UpkeepAnswer {
  readonly form: UpkeepForm;
  readonly done: number;
  readonly refused: readonly string[];
}

/** One row's clearing act, run as the reader's own. */
async function clear(ctx: AppContext, p: Principal, r: DeskRow, key: string): Promise<void> {
  if (r.form === 'due') {
    await snooze(ctx, p, r.key, 'Tomorrow');
    return;
  }
  if (r.form === 'stopped') {
    await release(ctx, p, r.key, undefined, key);
    return;
  }
  const f = await findItem(ctx, p, r.key);
  if (r.form === 'orphan') {
    const done = await closeMove(ctx, f);
    if (!done) throw badRequest(`${r.key} has no move of yours that closes it`);
    await move(ctx, p, r.key, { to: done.to, note: CLOSED_AS_SHIPPED }, key);
    return;
  }
  const moves = openMoves(f.kind.definition, f.item, f.caller, await membersOf(ctx.dbRead, p.orgId, f.kind.definition));
  const def = f.kind.definition;
  // Free to start: its first move on, short of done or parked. Noticed: the move that parks it.
  const want = r.form === 'freed' ? moves.find((m) => !['done', 'parked'].includes(classOf(def, m.to) ?? '')) : moves.find((m) => classOf(def, m.to) === 'parked');
  if (!want) throw badRequest(`${r.key} has no move of yours that clears it`);
  await move(ctx, p, r.key, { to: want.to, note: r.form === 'insight' ? 'Nothing to do, dismissed with its batch.' : undefined }, key);
}

/** Clears every row of one upkeep batch the reader holds now, or those of `only`, in one call; a row that will not clear is named, and the rest still clear. */
export async function clearUpkeep(ctx: AppContext, p: Principal, form: string, idem: string, only?: readonly string[]): Promise<UpkeepAnswer> {
  if (!isUpkeepForm(form)) throw badRequest(`upkeep is one of ${UPKEEP_FORMS.join(', ')}`);
  const { desk } = await readDesk(ctx, p, (slug) => slug, { elsewhere: false });
  const rows = desk.rows.filter((r) => clears(r, form));
  const refused: string[] = [];
  let done = 0;
  const each = rows.flatMap((x) => [x, ...(x.more ?? []).map((key) => ({ ...x, key }))]);
  for (const r of only ? each.filter((x) => only.includes(x.key)) : each) {
    try {
      await clear(ctx, p, r, `${idem}:${r.key}`);
      done++;
    } catch (err) {
      refused.push(`${r.key}: ${(err as Error).message}`);
    }
  }
  ctx.log.info('desk.upkeep.cleared', { form, done, refused: refused.length });
  return { form, done, refused };
}
