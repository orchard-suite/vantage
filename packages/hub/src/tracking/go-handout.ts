/**
 * The items a run was handed (its `handout`) get a go (VAN-3172 point 2,
 * VAN-3211). When a run takes a `handout` that names items, each item it
 * names that no go holds yet gets one from the person who handed it out,
 * with the `handout`'s words, from that run: the check carries them like
 * any started work, and never wakes the run it handed them to, which
 * builds them. A routine's run gets its gos the same way, as it fires.
 * Whoever handed it out may start builders in an item's space, or their
 * start of it waits for a yes, or they only read it and it gets none
 * (VAN-2045); the answer says which of the three each item is.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { startReach, whoStarts } from '../starters.ts';
import { itemTransaction } from './feed.ts';
import { giveGo } from './go-give.ts';
import { fromLabel, GO_OPEN } from './go.ts';
import { runQuery } from './query-read.ts';
import { HUB } from './store.ts';
import type { HandOut } from './handout.ts';

/** The most items one `handout` gives a go, as many as it names. */
export const HANDOUT_GOALS = 50;

/** The keys a `handout` hands: the items it names, then its query's. */
async function keysOf(ctx: AppContext, p: Principal, h: Pick<HandOut, 'items' | 'query'>): Promise<string[]> {
  const keys = [...(h.items ?? [])];
  if (h.query) keys.push(...(await runQuery(ctx, p, h.query, { limit: HANDOUT_GOALS })).rows.map((r) => r.key));
  return [...new Set(keys.map((k) => k.toUpperCase()))].slice(0, HANDOUT_GOALS);
}

/** What became of the items a `handout` names that no go held yet, by key: started, waiting for a yes, or not the giver's to start; and who may say yes. */
export interface HandedOut {
  readonly started: readonly string[];
  readonly asks: readonly string[];
  readonly refused: readonly string[];
  /** Whoever may say yes to the ones that wait or were refused, in a sentence's words. */
  readonly who: string;
}

/** What a claim's answer says of the items its `handout` named; nothing when each already had its go. */
export function handedText(h: HandedOut): string {
  const are = (keys: readonly string[]): string => `${keys.join(', ')} ${keys.length === 1 ? 'is' : 'are'}`;
  return [
    h.started.length ? `${are(h.started)} started for you, and a reorder of them changes what you take next` : '',
    h.asks.length ? `${are(h.asks)} not started: ${h.who} is asked for a yes first, since only they start builders there` : '',
    h.refused.length ? `${are(h.refused)} not yours to start: ask ${h.who}` : '',
  ].filter(Boolean).join('; ');
}

/**
 * Gives each item a run's `handout` names its go, from that run, as the
 * person who handed it out. `p` is the run's principal. An item that has
 * an open go already keeps it.
 */
export async function handoutGos(ctx: AppContext, p: Principal, h: Pick<HandOut, 'words' | 'items' | 'query' | 'by'>): Promise<HandedOut> {
  const keys = await keysOf(ctx, p, h);
  if (!keys.length) return { started: [], asks: [], refused: [], who: '' };
  const free = await ctx.db.query<{ id: string; key: string; space: string }>(
    `select g.id, g.key, g.workspace_id as space from items g where g.org_id = $1 and g.key = any($2::text[]) and g.class in ('not-started', 'in-progress') and not ${GO_OPEN} order by array_position($2::text[], g.key)`,
    [p.orgId, keys],
  );
  const reach = await startReach(ctx.db, h.by, free.map((i) => i.id));
  const from = fromLabel(p);
  await itemTransaction(ctx.db, async (tx) => {
    for (const i of free) await giveGo(tx, p.orgId, i.id, { by: h.by, ...(from ? { from } : {}), words: h.words, handed: true }, HUB);
  });
  ctx.log.info('go.handed-out', { run: p.run ?? null, goals: free.map((i) => i.key), elsewhere: keys.filter((k) => !free.some((i) => i.key === k)) });
  const of = (want: 'starts' | 'asks' | undefined) => free.filter((i) => reach.get(i.id) === want);
  const others = free.filter((i) => reach.get(i.id) !== 'starts');
  const yes = await whoStarts(ctx.db, others.map((i) => i.space));
  return { started: of('starts').map((i) => i.key), asks: of('asks').map((i) => i.key), refused: of(undefined).map((i) => i.key), who: [...new Set([...yes.values()].map((y) => y.who))].join(', or ') };
}

/** The open items a run works from its `handout` or its walk-in, by key, in the order they were given. */
export async function runWork(db: Db, orgId: string, run: string): Promise<string[]> {
  const rows = await db.query<{ key: string }>(`select g.key from items g where g.org_id = $1 and g.go ->> 'from' = $2 and ${GO_OPEN} order by g.go ->> 'at', g.key`, [orgId, fromLabel({ run })]);
  return rows.map((r) => r.key);
}
