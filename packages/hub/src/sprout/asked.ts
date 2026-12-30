/**
 * Each question a conversation put before its person, as it stands now
 * (VAN-5041 point 15, VAN-3142 point 4): the ones a wake brought, and the
 * ones on things an answer named. A question belongs to the first place
 * it was asked, and the chat draws it once: its card while it is open, and
 * one line once it is answered. Nothing is kept here: a question's answer
 * is on its own item or record, so a card answered on any page reads the
 * same in the chat. So is a snooze: it is the reader's own row on the item,
 * and an open question on an item they snoozed says when it comes back.
 */
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { choicesOf, snoozedFor } from '../desk/snooze.ts';
import type { Principal } from '../auth/principal.ts';
import { requireDecision } from '../decisions/read.ts';
import { asks, type AskCard } from '../tracking/questions.ts';
import type { Question } from '../tracking/state.ts';
import { findReadable, itemIdOf } from '../tracking/access.ts';
import { moversOf } from '../tracking/movers.ts';
import { newsOfWords, YOURS } from '../tracking/wake-words.ts';
import { linksFor } from '../text/links.ts';
import { cardOn, recordCard } from '../web/waiting-card.ts';
import { moveId } from './asked-shape.ts';
import type { AskedQuestion, EventBody } from './contract.ts';

/** One place a conversation asked something: a wake's message or an answer's turn, the thing, and when. */
interface Place {
  readonly at: string;
  readonly key: string;
  readonly kind: 'item' | 'record';
  /** The question, when the wake said which; else the one open on the thing at the time. */
  readonly question?: string;
  /** The wake said the item's next move is its person's, with no question on it. */
  readonly move?: true;
  readonly when: string;
}

/** Every place the conversation asked something, in the order it did. An answer's place is when its turn ended, never when its things were kept, so one kept late keeps its place. */
export async function placesAsked(db: Db, conversationId: string): Promise<Place[]> {
  const rows = await db.query<{ body: EventBody; at: Date }>(
    `select e.body, coalesce(d.at, e.at) as at
       from sprout_events e
       left join lateral (select t.seq, t.at from sprout_events t where e.body->>'kind' = 'turn.things' and t.conversation_id = e.conversation_id and t.body->>'kind' = 'turn.ended' and t.body->>'turn' = e.body->>'turn' order by t.seq desc limit 1) d on true
      where e.conversation_id = $1 and ((e.body->>'kind' = 'sent' and e.body ? 'hub') or (e.body->>'kind' = 'turn.things' and jsonb_array_length(e.body->'asks') > 0))
      order by coalesce(d.seq, e.seq)`,
    [conversationId],
  );
  return rows.flatMap(({ body, at }): Place[] => {
    const when = new Date(at).toISOString();
    if (body.kind === 'sent') return (body.news ?? newsOfWords(body.text) ?? []).flatMap((l) => (l.question || l.what === 'asks' || l.what === 'needs' ? [{ at: body.id, key: l.key, kind: 'item' as const, when, ...(l.question ? { question: l.question } : l.what === 'needs' ? { move: true as const } : {}) }] : []));
    if (body.kind !== 'turn.things') return [];
    return body.asks.flatMap((key) => {
      const kind = body.links[key]?.kind;
      return kind === 'item' || kind === 'record' ? [{ at: body.turn, key, kind, when }] : [];
    });
  });
}

/** What became of one question on an item, folded from its events. */
interface Told {
  readonly id: string;
  text: string;
  readonly step: boolean;
  readonly asked: string;
  ended?: { readonly at: string; readonly answer?: string; readonly by?: string };
}

const ANSWER_MAX = 160;
const oneLine = (text: string, max = ANSWER_MAX): string => {
  const line = text.split('\n').find((l) => l.trim())?.trim() ?? '';
  return line.length > max ? `${line.slice(0, max - 1).trimEnd()}…` : line;
};

/** A question in the words that ask it: the bold line it opens with, else its text when that is one short line, else its first sentence that asks. */
export function askLine(text: string): string {
  const bold = /^\s*\*\*(.+?)\*\*/s.exec(text)?.[1];
  const plain = (bold ?? text).replace(/\[([^\]\n]+)\]\([^)\s]+\)/g, '$1').replace(/\*\*/g, '');
  if (bold || (plain.trim().length <= ANSWER_MAX && !plain.trim().includes('\n'))) return oneLine(plain, 240);
  return oneLine(/[^.?!\n][^?\n]*?\?(?=\s|$)/.exec(plain)?.[0].split(/(?<=[.!])\s+(?=[A-Z])/).at(-1) ?? plain, 240);
}

/** Every question the items ever asked, by item id, oldest first. */
async function toldOf(db: Db, ids: readonly string[]): Promise<Map<string, Told[]>> {
  const out = new Map<string, Told[]>();
  if (!ids.length) return out;
  const rows = await db.query<{ item_id: string; type: string; at: Date; actor_id: string | null; actor_kind: string; data: Record<string, unknown> }>(
    `select item_id, type, at, actor_id, actor_kind, data from item_events where item_id = any($1::text[]) and type in ('asked', 'reworded', 'answered', 'withdrawn') order by position`,
    [[...ids]],
  );
  for (const r of rows) {
    const of = out.get(r.item_id) ?? [];
    out.set(r.item_id, of);
    const at = new Date(r.at).toISOString();
    if (r.type === 'asked') {
      of.push({ id: String(r.data['id']), text: String(r.data['text'] ?? ''), step: r.data['step'] === true, asked: at });
      continue;
    }
    const q = of.find((x) => x.id === r.data['asked']);
    if (!q) continue;
    if (r.type === 'reworded') q.text = String(r.data['text'] ?? q.text);
    else if (r.type === 'withdrawn') q.ended = { at };
    else {
      const picks = Array.isArray(r.data['picks']) ? (r.data['picks'] as string[]).join(', ') : '';
      const answer = oneLine(picks || String(r.data['answer'] ?? '') || String(r.data['text'] ?? ''));
      q.ended = { at, ...(answer ? { answer } : {}), ...(r.actor_kind !== 'agent' && r.actor_id ? { by: r.actor_id } : {}) };
    }
  }
  return out;
}

/** A record's ruling, once it has one: the choice accepting it decides, or that it was declined, and who ruled. */
async function rulingOf(ctx: AppContext, p: Principal, ref: string): Promise<Pick<AskedQuestion, 'state' | 'text' | 'title' | 'answer' | 'at' | 'mine'> | undefined> {
  const found = await requireDecision(ctx, p, ref, 'viewer').catch(() => undefined);
  if (!found) return undefined;
  const { row } = found;
  const text = row.ask ? askLine(row.ask.question) : row.title;
  if (row.status === 'proposed') return { state: 'open', text, title: row.title };
  if (row.status !== 'accepted' && row.status !== 'declined') return { state: 'gone', text, title: row.title };
  const last = (await ctx.dbRead.query<{ author_user_id: string | null; message: string; created_at: Date }>(`select author_user_id, message, created_at from decision_revisions where decision_id = $1 and (message like 'accepted%' or message like 'declined%') order by created_at desc limit 1`, [row.id]))[0];
  const label = row.status === 'accepted' ? row.ask?.choices.find((c) => c.decides)?.label : row.ask?.choices.find((c) => last?.message.includes(`Answered: ${c.label}:`))?.label;
  return { state: 'answered', text, title: row.title, answer: label ?? (row.status === 'accepted' ? 'Accepted' : 'Declined'), ...(last ? { at: new Date(last.created_at).toISOString() } : {}), ...(last?.author_user_id === p.userId ? { mine: true as const } : {}) };
}

/** The questions a conversation put before its person, in the order it first asked each. */
export async function askedIn(ctx: AppContext, p: Principal, conversationId: string): Promise<AskedQuestion[]> {
  const places = await placesAsked(ctx.db, conversationId);
  if (!places.length) return [];
  const links = await linksFor(ctx, p, places.map((x) => x.key));
  const items = [...new Set(places.flatMap((x) => (x.kind === 'item' && links.get(x.key)?.kind === 'item' ? [x.key] : [])))];
  const ids = new Map((await Promise.all(items.map(async (key) => [key, await itemIdOf(ctx, p.orgId, key)] as const))).flatMap(([key, id]) => (id ? [[key, id] as const] : [])));
  const told = await toldOf(ctx.db, [...new Set(ids.values())]);
  // Each question by the first place that asked it. The open steps of one item are one card, so they are one here too.
  const out = new Map<string, { key: string; kind: Place['kind']; places: string[]; told?: Told }>();
  const steps = new Map<string, string>();
  // The newest place that said an item's next move is its person's: one said before it is over.
  const moves = new Map<string, string>();
  for (const x of places) {
    if (!links.has(x.key)) continue;
    if (x.kind === 'record') {
      const id = `record:${x.key}`;
      const had = out.get(id);
      if (had) had.places.push(x.at);
      else out.set(id, { key: x.key, kind: 'record', places: [x.at] });
      continue;
    }
    if (x.move) {
      moves.set(x.key, x.at);
      continue;
    }
    const item = ids.get(x.key);
    const of = item ? (told.get(item) ?? []) : [];
    const q = x.question ? of.find((t) => t.id === x.question) : of.findLast((t) => t.asked <= x.when && (!t.ended || t.ended.at > x.when));
    if (!q || !item) continue;
    const id = q.step && !q.ended ? (steps.get(item) ?? q.id) : q.id;
    if (q.step && !q.ended) steps.set(item, id);
    const had = out.get(id);
    if (had) had.places.push(x.at);
    else out.set(id, { key: x.key, kind: 'item', places: [x.at], told: q });
  }
  const asked: AskedQuestion[] = [];
  for (const [id, x] of out) {
    const at = { id, key: x.key, places: [...new Set(x.places)] };
    if (x.kind === 'record') {
      const r = await rulingOf(ctx, p, x.key);
      const card = r?.state === 'open' ? await recordCard(ctx, p, x.key) : undefined;
      if (r) asked.push({ ...at, ...r, ...(card ? { card } : {}) });
      continue;
    }
    const t = x.told!;
    const said = { ...at, title: links.get(x.key)?.title ?? x.key, text: askLine(t.text), ...(t.step ? { step: true as const } : {}) };
    if (t.ended) asked.push({ ...said, state: t.ended.answer ? 'answered' : 'gone', ...(t.ended.answer ? { answer: t.ended.answer, at: t.ended.at } : {}), ...(t.ended.by === p.userId ? { mine: true as const } : {}) });
    else {
      const card = await openCard(ctx, p, x.key, t);
      asked.push({ ...said, state: card === 'gone' ? 'gone' : 'open', ...(card && card !== 'gone' ? { card } : {}) });
    }
  }
  const moving = [...moves.keys()].flatMap((key) => ids.get(key) ?? []);
  const theirs = new Set((await moversOf(ctx, p.orgId, moving, false)).flatMap((m) => (m.mover.kind === 'person' && m.mover.who === p.userId ? [m.item.key] : [])));
  for (const x of places) if (x.move && links.has(x.key)) asked.push({ id: moveId(x.at, x.key), key: x.key, title: links.get(x.key)?.title ?? x.key, text: YOURS, step: true, places: [x.at], state: theirs.has(x.key) && moves.get(x.key) === x.at ? 'open' : 'gone' });
  return withSnoozes(ctx, p, asked);
}

/** The open questions on items with what the reader may snooze each with, or when the one they snoozed comes back. */
async function withSnoozes(ctx: AppContext, p: Principal, asked: readonly AskedQuestion[]): Promise<AskedQuestion[]> {
  const keys = asked.flatMap((q) => (q.state === 'open' && !q.id.startsWith('record:') ? [q.key] : []));
  if (!keys.length) return [...asked];
  // An item that asks its person something never snoozes itself, so only their own snoozes count.
  const [snoozed, spaces] = await Promise.all([
    snoozedFor(ctx.db, p, []),
    ctx.db.query<{ key: string; settings: unknown }>('select i.key, w.settings from items i join workspaces w on w.id = i.workspace_id where i.org_id = $1 and i.key = any($2::text[])', [p.orgId, [...new Set(keys)]]),
  ]);
  const choices = new Map(spaces.map((s) => [s.key, choicesOf(s.settings).map((c) => c.label)] as const));
  return asked.map((q) => {
    if (q.state !== 'open' || q.id.startsWith('record:')) return q;
    const until = snoozed.get(q.key)?.until;
    const snooze = q.card ? choices.get(q.key) : undefined;
    return until ? { ...q, snoozed: until } : snooze ? { ...q, snooze } : q;
  });
}

/** The card of one open question, when the reader may answer it; `gone` when it left the item with no answer, as an item that shipped drops what it asked. */
async function openCard(ctx: AppContext, p: Principal, key: string, t: Told): Promise<AskCard | 'gone' | undefined> {
  const f = await findReadable(ctx, p, key).catch(() => undefined);
  if (!f) return undefined;
  if (!f.item.questions.some((q) => q.id === t.id)) return 'gone';
  const its = (q: Question): boolean => (t.step ? q.step === true : q.id === t.id);
  const mine = f.item.questions.filter((q) => its(q) && asks(q, p));
  return mine.length ? cardOn(ctx, p, { ...f, item: { ...f.item, questions: mine } }, key) : undefined;
}
