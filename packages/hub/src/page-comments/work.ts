/**
 * The work a comment became (VAN-5068, ORC-0069). A comment that orders
 * something built has its work filed and started by the hub, each item tied
 * to the comment; one that only asked has the work offered, and its
 * person's Start files and starts it. A comment with work has no result of
 * its own: this reads it from its items each time, so it says Done only
 * once every one shipped, and nobody writes it.
 */
import type { AppContext } from '../context.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { waitingElsewhere } from '../catalog/waits.ts';
import type { Approval } from '../catalog/ask.ts';
import { sha256 } from '../crypto.ts';
import { badRequest, forbidden, HttpError, notFound } from '../http.ts';
import { startOnItem } from '../sprout/item-start.ts';
import { itemLink } from '../text/links.ts';
import { personalWorkspace } from '../text/workspace-at.ts';
import { findItem, reachOf, visibleWhere } from '../tracking/access.ts';
import { builderTakes } from '../tracking/go.ts';
import { rootOf } from '../tracking/kinds.ts';
import { withRequired } from '../tracking/labels.ts';
import { moversOf, type ItemMover } from '../tracking/movers.ts';
import { kindToFile } from '../tracking/projects.ts';
import { questionMoving } from '../tracking/question-shape.ts';
import { kindsFor } from '../tracking/read.ts';
import { startItem } from '../tracking/start.ts';
import { startAskOf } from '../tracking/start-ask.ts';
import { put } from '../tracking/write.ts';
import { keepTitles } from '../writing/title.ts';
import { anchorLabel, type CommentItem, type CommentShown, type CommentWork, type OfferedWork, type Result, type SentBatch, type SentComment } from './contract.ts';
import { cameFrom, commentOf, offerWork, settleOffer, tieItem, tiedTo, type TiedRow } from './store.ts';

/** Work to file for a comment: a new item, or one that is there already. */
export type Work = OfferedWork | { readonly item: string };

/** The most items one comment becomes. */
const WORK_MAX = 12;
const ABOUT_MAX = 4_000;
export const WORK_SHAPE = 'A work line is a JSON list on one line: [{"title": "...", "done": ["..."], "kind": "shop/work", "about": "...", "template": "...", "after": [1]}], with kind, about, template, and after left out where there is none, or {"item": "SHOP-12"} for work that is there already (guide#answering-comments)';

const wrong = (n: number, why: string): HttpError => badRequest(`comment ${n}'s work line ${why}. ${WORK_SHAPE}`);
const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const FIELDS = ['title', 'done', 'kind', 'template', 'about', 'after', 'state'];

/** The work a written line adds to a comment: what it lists already is left out. */
export function readWork(c: Pick<SentComment, 'n' | 'work'>, line: string): Work[] {
  if (!line) return [];
  let list: unknown;
  try {
    list = JSON.parse(line);
  } catch {
    throw wrong(c.n, 'is not JSON');
  }
  if (!Array.isArray(list) || !list.length || list.length > WORK_MAX) throw wrong(c.n, `lists 1 to ${WORK_MAX} pieces of work`);
  const tied = new Set(c.work?.items.flatMap((i) => (i.key ? [i.key] : [])));
  const out: Work[] = [];
  for (const [at, x] of list.entries()) {
    if (!record(x)) throw wrong(c.n, 'lists one object for each piece of work');
    if (typeof x['item'] === 'string') {
      if (!tied.has(x['item'].trim())) out.push({ item: x['item'].trim() });
      continue;
    }
    const other = Object.keys(x).find((k) => !FIELDS.includes(k));
    if (other) throw wrong(c.n, `has no ${other}`);
    const words = (k: string): string | undefined => {
      const v = x[k];
      if (v === undefined) return undefined;
      if (typeof v !== 'string') throw wrong(c.n, `gives ${k} as words`);
      return v.trim() || undefined;
    };
    const done = x['done'];
    if (!Array.isArray(done) || !done.every((d) => typeof d === 'string')) throw wrong(c.n, 'gives done as a list of lines');
    const after = x['after'];
    if (after !== undefined && (!Array.isArray(after) || !after.every((n) => Number.isInteger(n) && n >= 1 && n <= at))) throw wrong(c.n, 'names in after only work listed before it, by its place');
    const ask = startAskOf({ title: words('title'), done: done as string[], template: words('template') });
    const about = words('about');
    if (about && about.length > ABOUT_MAX) throw wrong(c.n, `says what one piece of work is about in at most ${ABOUT_MAX} characters`);
    const kind = words('kind');
    out.push({ ...ask, ...(kind ? { kind } : {}), ...(about ? { about } : {}), ...((after as number[] | undefined)?.length ? { after: after as number[] } : {}) });
  }
  if (out.length < list.length && out.some((w) => 'after' in w && w.after)) throw wrong(c.n, 'adds work beside what is filed: file it first, then link what it waits on');
  return out;
}

/** A comment's work as its line says it: what is filed, with where each stands, or what is offered. */
export const workText = (c: Pick<SentComment, 'work' | 'offers'>): string =>
  c.offers?.length ? JSON.stringify(c.offers) : c.work ? JSON.stringify(c.work.items.map((i) => (i.key ? { item: i.key, title: i.title, state: i.state } : { title: i.title, state: i.state }))) : '';

/** The words on a comment whose work is held up on its person, and where they act. */
interface Ask {
  readonly note: string;
  readonly act: NonNullable<CommentWork['act']>;
}
interface Stand extends CommentItem {
  readonly over?: 'shipped' | 'aside';
  readonly building?: true;
  readonly ask?: Ask;
}

const named = (source: string): string => source.slice(0, 1).toUpperCase() + source.slice(1);

/** Where one open item stands for the comment's person: an approval of theirs, a question or a start that is theirs, a wait, a run, or the line. */
function standOf(m: ItemMover | undefined, item: CommentItem & { readonly key: string; readonly url: string }, p: Principal, approval: Approval | undefined, /** Its place in its comment's list, by its key and by its id, while it is open. */ places: ReadonlyMap<string, number>, people: ReadonlyMap<string, string>): Stand {
  const open = (label: string): Ask['act'] => ({ label, href: item.url });
  if (approval) return { ...item, state: 'waits for you', ask: { note: 'The change is ready. It waits for your approval.', act: approval.url ? { label: `Approve in ${named(approval.source)}`, href: approval.url } : open('Open it') } };
  if (!m) return { ...item, state: 'queued' };
  const { mover, turn } = m;
  const q = questionMoving(m.item);
  if (mover.kind === 'nobody') return { ...item, state: 'waits for you', ask: { note: 'Nobody is on it now. Say who takes it.', act: open('Open it') } };
  const go = m.item.go;
  // A started item with nothing asked of its person is the check's to move, before the check has said so.
  const carried = !!go && !go.paused && go.move !== 'person' && !q && turn.person?.as !== 'approver';
  if (mover.kind === 'person' && mover.who === p.userId && !carried) {
    if (go?.paused) return { ...item, state: 'paused', ask: { note: 'You paused it. It goes on when you start it.', act: open('Open it') } };
    if (!go && !q && m.item.class === 'not-started') return { ...item, state: 'not started', ask: { note: 'It is filed, and nothing has started it yet.', act: open('Open it') } };
    return { ...item, state: 'waits for you', ask: { note: q ? `It asks you: ${q.header ?? 'a question'}.` : `It waits on ${turn.person?.as === 'approver' ? 'your yes' : 'you'}.`, act: open(q ? 'Answer it' : 'Open it') } };
  }
  if (m.item.claim || m.item.holders.length || m.item.class === 'in-progress') return { ...item, state: 'building', building: true };
  // One the check carries with the work it waits on still waits for it, as its links say.
  const waits = turn.waits?.length ? turn.waits : m.item.links.flatMap((l) => (l.rel === 'waits-on' && places.has(l.target) ? [l.target] : []));
  if (waits.length) {
    const at = waits.map((k) => places.get(k));
    return { ...item, state: at.every((n) => n !== undefined) ? `waits for ${at.join(' and ')}` : 'waits for other work' };
  }
  if (mover.kind === 'person' && mover.who !== p.userId) return { ...item, state: `waits for ${people.get(mover.who) ?? 'someone else'}` };
  return { ...item, state: 'queued' };
}

/** What a comment says of its work, and its result, from where each item stands. */
function told(c: SentComment, items: readonly Stand[]): SentComment {
  const { offers: _offers, ...rest } = c;
  const say = (result: Result, says: string, more: Pick<CommentWork, 'note' | 'act'> = {}): SentComment => ({ ...rest, result, work: { items: items.map(({ over: _o, building: _b, ask: _a, ...i }) => i), says, ...more } });
  const ask = items.find((i) => i.ask)?.ask;
  if (ask) return say('needs-you', 'Needs you', ask);
  const shipped = items.filter((i) => i.over === 'shipped').length;
  const of = items.filter((i) => i.over !== 'aside').length;
  const tally = of > 1 ? `, ${shipped} of ${of} shipped` : '';
  if (items.every((i) => i.over)) return of ? say('changed', `Done${tally}`) : say('answered', 'Set aside', { note: 'Its work was set aside, so nothing more happens here.' });
  if (shipped || items.some((i) => i.building)) return say('open', `Building${tally}`);
  return say('open', 'Queued', { note: c.answer ?? 'You said do this, so the work is filed and started.' });
}

/** Batches with what came of each comment read from its work; a comment with none keeps what was written on it. */
export async function withWork(ctx: AppContext, p: Principal, batches: readonly SentBatch[]): Promise<SentBatch[]> {
  const ids = batches.flatMap((b) => b.comments.map((c) => c.id));
  const rows = await tiedTo(ctx.db, ids);
  const byComment = new Map<string, TiedRow[]>();
  for (const r of rows) byComment.set(r.comment, [...(byComment.get(r.comment) ?? []), r]);
  const reads = rows.length ? await standReads(ctx, p, rows) : undefined;
  return batches.map((b) => ({
    ...b,
    comments: b.comments.map((c) => {
      const mine = byComment.get(c.id);
      if (mine && reads) return told(c, reads(mine));
      if (!c.offers?.length) return c;
      const n = c.offers.length;
      return { ...c, result: 'needs-you' as const, work: { items: c.offers.map((o) => ({ title: o.title, state: 'not started' })), offered: true as const, says: 'Needs you', ...(c.answer ? {} : { note: `This needs ${n === 1 ? 'work' : `${n} pieces of work`} built first.` }) } };
    }),
  }));
}

/** Reads once everything the items' standings need, and answers how one comment's items stand. */
async function standReads(ctx: AppContext, p: Principal, rows: readonly TiedRow[]): Promise<(rows: readonly TiedRow[]) => Stand[]> {
  const vis = visibleWhere(await reachOf(ctx, p), 2);
  const open = [...new Set(rows.flatMap((r) => (r.class && r.class !== 'done' && r.class !== 'parked' ? [r.id] : [])))];
  const [seen, movers, waiting] = await Promise.all([
    ctx.db.query<{ id: string }>(`select i.id from items i where i.id = any($1::text[]) and ${vis.sql}`, [rows.map((r) => r.id), ...vis.params]),
    moversOf(ctx, p.orgId, open),
    open.length ? waitingElsewhere(ctx, p) : undefined,
  ]);
  const sees = new Set(seen.map((r) => r.id));
  const byId = new Map(movers.map((m) => [m.item.id, m]));
  const approvals = new Map((waiting?.rows ?? []).flatMap((a) => (a.frees ?? []).map((f) => [f.key, a] as const)));
  const others = [...new Set(movers.flatMap((m) => (m.mover.kind === 'person' && m.mover.who !== p.userId ? [m.mover.who] : [])))];
  const people = new Map(others.length ? (await ctx.db.query<{ id: string; name: string }>(`select id, coalesce(display_name, email, 'someone else') as name from users where id = any($1::text[])`, [others])).map((r) => [r.id, r.name]) : []);
  return (mine) => {
    const kept = mine.filter((r) => r.key);
    const places = new Map(kept.flatMap((r, i) => (r.class === 'done' || r.class === 'parked' ? [] : [[r.key!, i + 1] as const, [r.id, i + 1] as const])));
    return kept.map((r): Stand => {
      if (!sees.has(r.id)) return { title: 'Work you may not open', state: r.class === 'done' ? 'shipped' : 'under way', ...(r.class === 'done' ? { over: 'shipped' as const } : r.class === 'parked' ? { over: 'aside' as const } : { building: true as const }) };
      const item = { key: r.key!, title: r.title!, url: itemLink(ctx, r.space!, r.key!) };
      if (r.class === 'done') return { ...item, state: 'shipped', over: 'shipped' };
      if (r.class === 'parked') return { ...item, state: 'set aside', over: 'aside' };
      return standOf(byId.get(r.id), { ...item, state: '' }, p, approvals.get(r.key!), places, people);
    });
  };
}

/** The person's own comment an item was filed for, with where its work stands, for the item's page. */
export async function commentShown(ctx: AppContext, p: Principal, itemId: string): Promise<CommentShown | undefined> {
  const from = await cameFrom(ctx.db, p.userId, itemId);
  const held = from?.batch.comments.find((c) => c.n === from.n);
  if (!from || !held) return undefined;
  const [b] = await withWork(ctx, p, [{ ...from.batch, comments: [held] }]);
  return { batch: b!.id, page: b!.page, title: b!.title, comment: b!.comments[0]! };
}

/** Where a new item goes: the list its line names, or its person's own tasks when it names none or that list takes nothing from them. */
async function filed(ctx: AppContext, p: Principal, b: SentBatch, c: SentComment, w: OfferedWork, waits: readonly string[]): Promise<string> {
  const from = `Asked for in a comment on [${b.title.replace(/[[\]]/g, '')}](${ctx.config.PUBLIC_URL}${b.page}): ${anchorLabel(c.anchor).replace(/\s+/g, ' ').slice(0, 200)}.`;
  const body = [from, ...(w.about ? ['', w.about] : []), '', '## Done when', '', ...w.done.map((d) => `- ${d}`), ''].join('\n');
  // The same work sent twice for one comment is one item.
  const key = `comment:${c.id}:${(await sha256(w.title)).slice(0, 16)}`;
  const item = { title: w.title, body, owner: 'me', ...(waits.length ? { waits } : {}) };
  if (w.kind) {
    const kind = await kindToFile(ctx, p, w.kind);
    if (!kind) throw notFound(`a list of work named ${w.kind}`);
    try {
      return (await put(ctx, p, { kind: kind.address, ...item, labels: withRequired(kind.definition, {}) }, key)).key;
    } catch (err) {
      if (!(err instanceof HttpError) || err.status !== 403) throw err;
    }
  }
  const own = await personalWorkspace(ctx, p, 'author');
  const tasks = (await kindsFor(ctx, p)).find((k) => k.workspace_id === own.id && rootOf(k.definition) === 'task');
  if (!tasks) throw new HttpError(409, 'name the list this work goes in, as kind: its person keeps no task list of their own');
  return (await put(ctx, p, { kind: tasks.address, ...item, labels: withRequired(tasks.definition, {}) }, key)).key;
}

/** Files a comment's work, ties each item to it as it is made, and starts each; work that waits on another of them starts once that is done. Answers what did not start, and why. */
async function fileAndStart(ctx: AppContext, p: Principal, b: SentBatch, c: SentComment, work: readonly Work[]): Promise<{ readonly keys: readonly string[]; readonly not: readonly string[] }> {
  const keys: string[] = [];
  for (const w of work) {
    const key = 'item' in w ? (await findItem(ctx, p, w.item)).item.key : await filed(ctx, p, b, c, w, (w.after ?? []).map((n) => keys[n - 1]!));
    await tieItem(ctx.db, p, c.id, key);
    keys.push(key);
  }
  const not: string[] = [];
  for (const [i, w] of work.entries()) {
    const key = keys[i]!;
    const template = 'item' in w ? undefined : w.template;
    const waits = !('item' in w) && !!w.after?.length;
    try {
      const own = template !== undefined || !builderTakes(rootOf((await findItem(ctx, p, key)).kind.definition));
      if (own && !waits) await startOnItem(ctx, p, key, template ? { template } : {});
      else await startItem(ctx, p, key, 'after', `comment:${c.id}:start:${key}`, undefined, template);
    } catch (err) {
      // It stays filed and tied: its comment says it is not started, and links it.
      if (!(err instanceof HttpError)) throw err;
      not.push(`${key} did not start: ${err.message}`);
    }
  }
  ctx.log.info('comments.work', { batch: b.id, comment: c.n, items: keys, notStarted: not.length });
  return { keys, not };
}

/** What Sprout's work line does: ordered work is filed and started now; work its comment only asked about is offered. Answers what it did, for the agent that wrote it. */
export async function doWork(ctx: AppContext, p: Principal, b: SentBatch, c: SentComment, items: readonly Work[], ordered: boolean): Promise<string> {
  if (!ordered) {
    const fresh = items.flatMap((w) => ('item' in w ? [] : [w]));
    if (fresh.length < items.length) throw badRequest(`comment ${c.n} offers work that is filed already: set its result to start to begin it, or name new work`);
    const kept = await keepTitles(ctx, p, fresh.map((w) => w.title), 'change', fresh.map((w) => w.about));
    await offerWork(ctx.db, p.userId, c.id, fresh.map((w, i) => ({ ...w, title: kept.titles[i] ?? w.title })));
    return 'offers its work, and waits for its person to press Start';
  }
  const { keys, not } = await fileAndStart(ctx, p, b, c, items);
  return `filed ${keys.join(', ')}${not.length ? `; ${not.join('; ')}` : keys.length === 1 ? ' and started it' : ' and started them'}`;
}

/** The person's press on offered work: Start files and starts it, and closing the offer lets it go. Only the person presses, never an agent. */
export async function answerOffer(ctx: AppContext, p: Principal, commentId: string, start: boolean): Promise<SentBatch> {
  if (isAgent(p)) throw forbidden('only the person whose comment it is starts the work it offers, from the comment');
  const held = await commentOf(ctx.db, p.userId, commentId);
  const c = held?.comments.find((x) => x.id === commentId);
  if (!held || !c) throw notFound('that comment');
  if (!c.offers?.length) throw new HttpError(409, 'that comment offers no work now');
  if (start) await fileAndStart(ctx, held.conversationId ? { ...p, conversation: held.conversationId } : p, held, c, c.offers);
  await settleOffer(ctx.db, p.userId, commentId, start ? 'You pressed Start, so the work is filed and started.' : undefined);
  const now = await commentOf(ctx.db, p.userId, commentId);
  return (await withWork(ctx, p, [now ?? held]))[0]!;
}
