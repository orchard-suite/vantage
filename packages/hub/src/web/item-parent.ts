/**
 * What an item's page says of its parent beyond its name and state: how
 * many of its parts are done, and what it waits on the reader to do. A
 * task is often one step of its parent, and the act the step needs (an
 * answer, an approval) lives on the parent, so the page says so where the
 * reader decides their move.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem, type Found } from '../tracking/access.ts';
import { standsOf } from '../tracking/order-stands.ts';
import { itemTurn } from '../tracking/item-turn.ts';
import { isOrder, orderMoveOf } from '../tracking/order.ts';
import { relatedOf } from '../tracking/related.ts';
import { plainText } from '../decisions/lead.ts';

export interface ParentTurn {
  /** Its parts the reader may see, and how many are done. */
  readonly parts: { readonly done: number; readonly total: number };
  /** What it waits on the reader to do, as the turn says it: "answer its question". Absent when its move is someone else's. */
  readonly asks?: string;
  /** The ask of the question it waits on the reader to answer: its first paragraph, in its asker's words, as plain text. */
  readonly question?: string;
}

/** The words of a turn after whom it names: "Ada Example, to answer its question: …" is "answer its question". */
const doing = (text: string): string | undefined => /, to ([^:]+)/.exec(text)?.[1]?.trim();

/**
 * What a parent's turn asks of the reader on a part's page. A parent that
 * only waits to be started asks nothing there: a part keeps its own start,
 * and its parent never takes its card over to send the reader back up.
 */
export const parentAsk = (cls: string, text: string): string | undefined => {
  const asks = doing(text);
  return cls === 'not-started' && asks?.startsWith('start it') ? undefined : asks;
};

/** The parent's parts and what it asks of the reader; nothing when the reader may not read it. */
export async function parentTurn(ctx: AppContext, p: Principal, key: string): Promise<ParentTurn | undefined> {
  const f = await findItem(ctx, p, key).catch(() => undefined);
  if (!f) return undefined;
  const [{ turn }, related] = await Promise.all([itemTurn(ctx, f.item, f.kind.definition), relatedOf(ctx, p, f, 0)]);
  const who = turn?.person?.who;
  // An order's move is on the items it waits on, never on the order: a part of one keeps its own move.
  const asks = f.item.class !== 'done' && !isOrder(f.kind.definition) && turn && who?.kind === 'user' && who.id === p.userId ? parentAsk(f.item.class, turn.text) : undefined;
  const text = asks ? f.item.questions.find((q) => q.to.some((o) => o.kind === 'user' && o.id === p.userId))?.text ?? f.item.questions[0]?.text : undefined;
  // A question leads with its ask in bold, then what it does and its risk; the card quotes the ask.
  const question = text ? plainText(text.split(/\n\s*\n/)[0] ?? text) : undefined;
  return { parts: { done: related.partsDone, total: related.partsTotal }, ...(asks ? { asks } : {}), ...(question ? { question } : {}) };
}

/**
 * For an open order whose move is its person's: each item its items wait
 * on that the reader moves next, so the order's page sends them to the
 * step and never only says it waits. Only items the reader may read.
 */
export async function orderSteps(ctx: AppContext, p: Principal, f: Found): Promise<{ readonly key: string; readonly title: string; readonly url: string }[] | undefined> {
  if (!isOrder(f.kind.definition) || orderMoveOf(f.item) !== 'person') return undefined;
  const goals = f.item.links.filter((l) => l.rel === 'waits-on' && !l.target.includes(':')).map((l) => l.target);
  const mine = [...(await standsOf(ctx, f.item.orgId, p.userId, goals)).values()].flat().filter((s) => s.mine);
  const out = new Map<string, { key: string; title: string; url: string }>();
  for (const s of mine) if (!out.has(s.key) && (await findItem(ctx, p, s.key).catch(() => undefined))) out.set(s.key, { key: s.key, title: s.title, url: s.url });
  return [...out.values()];
}
