/**
 * What a chief of staff's conversation has for its person, read without
 * opening it: each question and step of theirs that still waits and that they did not snooze, and each
 * item that stopped or shipped (VAN-5041 point 15). It is worked out from
 * the conversation's news each time and kept nowhere. An item says only
 * the last thing that happened to it, and one that stopped is no news once
 * it ended or somebody works it again.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { linksFor } from '../text/links.ts';
import { itemIdOf } from '../tracking/access.ts';
import { statesByIds } from '../tracking/store.ts';
import { isChatNews, type NewsLine } from '../tracking/wake-words.ts';
import { askedIn } from './asked.ts';
import { isMove } from './asked-shape.ts';
import type { ChiefLine, ChiefNews } from './chief-news-shape.ts';

/** The items among these keys that ended, or that somebody works now. */
async function movedOn(ctx: AppContext, orgId: string, keys: readonly string[]): Promise<ReadonlySet<string>> {
  const ids = (await Promise.all(keys.map((key) => itemIdOf(ctx, orgId, key)))).filter((id) => id !== undefined);
  if (!ids.length) return new Set();
  const states = await statesByIds(ctx.dbRead, ids);
  return new Set(states.filter((s) => s.class === 'done' || s.class === 'parked' || s.claim).map((s) => s.key));
}

export async function chiefNews(ctx: AppContext, p: Principal, conversationId: string): Promise<ChiefNews> {
  const [wakes, asked] = await Promise.all([
    ctx.db.query<{ news: readonly NewsLine[]; at: Date }>("select body->'news' as news, at from sprout_events where conversation_id = $1 and body->>'kind' in ('sent', 'news') and jsonb_array_length(coalesce(body->'news', '[]')) > 0 order by seq desc", [conversationId]),
    askedIn(ctx, p, conversationId),
  ]);
  const open = asked.filter((q) => q.state === 'open' && !q.snoozed);
  // An item that asks something says so in its question, never a second time as a move.
  const asking = new Set(open.filter((q) => !isMove(q)).map((q) => q.key));
  const waits = open
    .filter((q) => !isMove(q) || !asking.has(q.key))
    .reverse()
    .map((q): ChiefLine => (q.step ? { what: 'needs', key: q.key, text: isMove(q) ? q.title : q.text } : { what: 'asks', key: q.key, text: q.text }));
  // A message from another chat is its agent's to act on, and no news for the person's card.
  const came = wakes.find((w) => !isChatNews(w.news));
  const last = new Map<string, NewsLine>();
  for (const l of wakes.flatMap((w) => w.news)) if ((l.what === 'shipped' || l.what === 'stopped') && !last.has(l.key)) last.set(l.key, l);
  const [links, over] = await Promise.all([linksFor(ctx, p, [...last.keys()]), movedOn(ctx, p.orgId, [...last.values()].filter((l) => l.what === 'stopped').map((l) => l.key))]);
  const happened = [...last.values()].flatMap((l): ChiefLine[] => {
    const link = links.get(l.key);
    return link && l.what !== 'chat' && !(l.what === 'stopped' && over.has(l.key)) ? [{ what: l.what, key: l.key, text: link.title ?? l.title }] : [];
  });
  return { lines: [...waits, ...happened], ...(came ? { at: new Date(came.at).toISOString() } : {}) };
}
