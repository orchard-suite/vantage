/**
 * What an item's page says of its parent beyond its name and state: how
 * many of its parts are done, and what it waits on the reader to do. A
 * task is often one step of its parent, and the act the step needs (an
 * answer, an approval) lives on the parent, so the page says so where the
 * reader decides their move.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem, findItemById, type Found } from '../tracking/access.ts';
import { maybe } from '../db/db.ts';
import { atWork } from '../tracking/go.ts';
import { standsOf } from '../tracking/go-stands.ts';
import { rootOf } from '../tracking/kinds.ts';
import { isEpic, typeOf } from '../tracking/row-facts.ts';
import { itemTurn } from '../tracking/item-turn.ts';
import { relatedOf } from '../tracking/related.ts';
import { plainText } from '../decisions/lead.ts';
import type { ParentParts } from './item-crossing.ts';

/** The most parts an item's page lists; past it the page names the read for the rest. */
export const ITEM_PAGE_PARTS = 200;

export interface ParentTurn {
  /** Its parts as a page draws them, for a part's page that shows the rest of them. */
  readonly around: ParentParts;
  /** What it is, as the chip on its own page says it: "Epic", "Feature". */
  readonly word: string;
  /** Its parts the reader may see, and how many are done. */
  readonly parts: { readonly done: number; readonly total: number };
  /** It has started, and nobody works it or anything under it now. */
  readonly idle?: true;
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

/** Whether a builder or a person works an item, or anything under it, now. */
async function busyUnder(ctx: AppContext, id: string): Promise<boolean> {
  return !!(await maybe(
    ctx.dbRead,
    `with recursive under (id) as (select $1::text union select c.id from items c join under u on c.parent_id = u.id)
     select 1 from items i join under u on u.id = i.id where i.class in ('not-started', 'in-progress') and (jsonb_array_length(i.holders) > 0 or ${atWork('i')}) limit 1`,
    [id],
  ));
}

/** The parent's parts and what it asks of the reader; nothing when the reader may not read it. */
export async function parentTurn(ctx: AppContext, p: Principal, id: string): Promise<ParentTurn | undefined> {
  const f = await findItemById(ctx, p, id).catch(() => undefined);
  if (!f) return undefined;
  const [{ turn }, related, busy] = await Promise.all([itemTurn(ctx, f.item, f.kind.definition), relatedOf(ctx, p, f, ITEM_PAGE_PARTS), f.item.class === 'in-progress' ? busyUnder(ctx, id) : true]);
  const who = turn?.person?.who;
  const asks = f.item.class !== 'done' && turn && who?.kind === 'user' && who.id === p.userId ? parentAsk(f.item.class, turn.text) : undefined;
  const text = asks ? f.item.questions.find((q) => q.to.some((o) => o.kind === 'user' && o.id === p.userId))?.text ?? f.item.questions[0]?.text : undefined;
  // A question leads with its ask in bold, then what it does and its risk; the card quotes the ask.
  const question = text ? plainText(text.split(/\n\s*\n/)[0] ?? text) : undefined;
  const root = rootOf(f.kind.definition) ?? null;
  const word = typeOf(f.item.labels['type'], f.kind.name, root, isEpic(related, root)).text;
  return { around: related, word, parts: { done: related.partsDone, total: related.partsTotal }, ...(busy ? {} : { idle: true as const }), ...(asks ? { asks } : {}), ...(question ? { question } : {}) };
}

/**
 * For a started item whose move is its person's: each item it waits on
 * that the reader moves next, so its page sends them to the step and
 * never only says it waits. Only items the reader may read.
 */
export async function goSteps(ctx: AppContext, p: Principal, f: Found): Promise<{ readonly key: string; readonly title: string; readonly url: string }[] | undefined> {
  if (f.item.go?.move !== 'person' || f.item.class === 'done' || f.item.class === 'parked') return undefined;
  const mine = (await standsOf(ctx, f.item.orgId, p.userId, [f.item.id])).get(f.item.id)?.filter((s) => s.mine && s.key !== f.item.key) ?? [];
  const out = new Map<string, { key: string; title: string; url: string }>();
  for (const s of mine) if (!out.has(s.key) && (await findItem(ctx, p, s.key).catch(() => undefined))) out.set(s.key, { key: s.key, title: s.title, url: s.url });
  return out.size ? [...out.values()] : undefined;
}
