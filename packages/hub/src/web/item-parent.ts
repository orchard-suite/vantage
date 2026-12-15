/**
 * What an item's page says of its parent beyond its name and state: how
 * many of its parts are done, and what it waits on the reader to do. A
 * task is often one step of its parent, and the act the step needs (an
 * answer, an approval) lives on the parent, so the page says so where the
 * reader decides their move.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem } from '../tracking/access.ts';
import { itemTurn } from '../tracking/item-turn.ts';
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

/** The parent's parts and what it asks of the reader; nothing when the reader may not read it. */
export async function parentTurn(ctx: AppContext, p: Principal, key: string): Promise<ParentTurn | undefined> {
  const f = await findItem(ctx, p, key).catch(() => undefined);
  if (!f) return undefined;
  const [{ turn }, related] = await Promise.all([itemTurn(ctx, f.item, f.kind.definition), relatedOf(ctx, p, f, 0)]);
  const who = turn?.person?.who;
  const asks = f.item.class !== 'done' && turn && who?.kind === 'user' && who.id === p.userId ? doing(turn.text) : undefined;
  const text = asks ? f.item.questions.find((q) => q.to.some((o) => o.kind === 'user' && o.id === p.userId))?.text ?? f.item.questions[0]?.text : undefined;
  // A question leads with its ask in bold, then what it does and its risk; the card quotes the ask.
  const question = text ? plainText(text.split(/\n\s*\n/)[0] ?? text) : undefined;
  return { parts: { done: related.partsDone, total: related.partsTotal }, ...(asks ? { asks } : {}), ...(question ? { question } : {}) };
}
