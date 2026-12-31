/**
 * What changed under an approved item, for the person who answers whether
 * it still holds (VAN-3111, VAN-5084): each thing by its own title, with
 * its words now beside its words then, so they judge the change on the
 * item's card and leave it only to read more. The words come from what
 * each version kept, and no model is asked (VAN-0007). Worked out for a
 * page alone: an agent reads `#footing` (footing-diff.ts).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { accessibleWorkspaces } from '../authz.ts';
import { maybe } from '../db/db.ts';
import { calendarDay, dayOf, minuteText } from '../day.ts';
import { keptRecord, present, recordUrl } from '../decisions/read.ts';
import { placedByIds, refOf, type PlacedRow } from '../decisions/repo.ts';
import type { Decision, Position } from '../decisions/types.ts';
import { loadStored, type ImportMap } from '../documents/model.ts';
import { boxHash } from '../identity/things.ts';
import { readsLine, standardReader } from '../standards/access.ts';
import { listed } from '../guide/cron-words.ts';
import { itemHref } from '../web/item-href.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { findItem } from './access.ts';
import { movedUnder, type Moved } from './footing-read.ts';
import { markOf, rulesSince, type RuleChange } from './footing-rules.ts';
import { swapOf, swapped, whole, type Part, type Swap, type Swapped } from './footing-words.ts';
import type { Footing } from './footing.ts';
import { people } from './item-turn.ts';
import type { ItemState } from './state.ts';

/** One thing that changed under the item. */
export interface FootingChange {
  /** What kind of change it is, in a word or two: New rule, Reworded, Decision. */
  readonly tag: string;
  readonly title: string;
  readonly swaps: readonly Swap[];
  /** When it changed and by whom, in sentences. */
  readonly meta: string;
  /** The change as the start of a sentence, for a card with this one alone: "A rule was added". */
  readonly says: string;
  /** Where it reads whole, and the name its link says. */
  readonly open?: { readonly name: string; readonly href: string };
}

export interface FootingChanges {
  readonly list: readonly FootingChange[];
  /** How many more changed where the reader cannot open. */
  readonly hidden: number;
  /** The mark of all of it, which the answer hands back (footing-rules.ts). */
  readonly read: string;
  /** The reader approved the item. */
  readonly mine: boolean;
}

/** What the changes are told with: the reader, the approval, and the names of people. */
interface Telling {
  readonly ctx: AppContext;
  readonly p: Principal;
  readonly item: ItemState;
  readonly footing: Footing;
  readonly open: ReadonlySet<string>;
  /** "You approved this work", or "This work was approved". */
  readonly mine: boolean;
  /** The one change on the card, which has the room to say more. */
  readonly alone: boolean;
}

type When = Date | string;

const dayAt = (at: When): string => calendarDay(dayOf(at));

/** What is left over the few sentences shown. */
const moreText = (s: Pick<Swapped, 'more'>, where: string): string => (s.more ? ` ${s.more} more changed in ${where}.` : '');

/** When a thing changed, and where in it. */
const changedText = (at: When | undefined, places: readonly string[]): string => `Changed${at === undefined ? ' since' : ` ${dayAt(at)}`}${places.length ? `, in ${listed(places)}` : ''}.`;

/** Who accepted a record and when; on the day of the approval, both by the minute, since the order is what matters. */
function acceptedText(t: Telling, row: PlacedRow, names: ReadonlyMap<string, string>): string {
  const at = row.accepted_at;
  if (!at) return '';
  const who = row.accepted_by === t.p.userId ? 'You' : names.get(row.accepted_by ?? '');
  const same = dayOf(at) === dayOf(t.footing.at);
  const line = `${who ? `${who} accepted it` : 'It was accepted'} ${dayAt(at)}${same ? ` at ${minuteText(at)}` : ''}.`;
  return same ? `${line} ${t.mine ? 'You approved this work' : 'This work was approved'} at ${minuteText(t.footing.at)}.` : line;
}

/** How strictly a rule holds, and whom: "A must, for agents and systems." */
const bindingText = (x: Position): string => `${/^[aeiou]/i.test(x.binding) ? 'An' : 'A'} ${x.binding}, for ${listed(x.binds)}.`;

/** When a record first read as it does now, after the approval. */
async function sinceOf(t: Telling, id: string): Promise<Date | undefined> {
  const row = await maybe<{ at: Date | null }>(t.ctx.dbRead, 'select min(r.created_at) as at from decision_revisions r join decisions d on d.id = r.decision_id where d.id = $1 and r.substance = d.substance and r.created_at > $2::timestamptz', [id, t.footing.at]);
  return row?.at ?? undefined;
}

/** The link to a record, where the reader opens its space. */
async function recordOpen(t: Telling, row: PlacedRow): Promise<Pick<FootingChange, 'open'>> {
  const ws = t.open.has(row.workspace_id) ? await workspaceById(t.ctx.dbRead, row.workspace_id) : undefined;
  return ws ? { open: { name: refOf(row), href: recordUrl(ws.slug, refOf(row)) } } : {};
}

/** The parts of a record that say what was decided: what its substance is made of. */
const recordParts = (d: Decision): Part[] => [
  ['its title', d.title],
  ['its rule', d.position?.line ?? ''],
  ['the decision', d.decision],
  ['its consequences', d.consequences],
];

const ENDED: Readonly<Partial<Record<Decision['status'], string>>> = { superseded: 'replaced', deprecated: 'retired', declined: 'declined', proposed: 'opened again' };

async function recordChange(t: Telling, m: Moved, row: PlacedRow, names: ReadonlyMap<string, string>): Promise<FootingChange> {
  const pinned = t.footing.records.find((r) => r.id === row.id);
  const open = await recordOpen(t, row);
  const [now] = await present(t.ctx, t.p, [row]);
  // A record accepted beside one it rests on, which the item never named.
  if (!pinned) return { tag: 'New decision', title: row.title, says: 'A decision was accepted', swaps: now?.position ? [{ now: whole(now.position.line) }] : [], meta: `${acceptedText(t, row, names)} It ${m.change}.`.trim(), ...open };
  const at = await sinceOf(t, row.id);
  const then = now && (await maybe<{ snapshot: Record<string, unknown> }>(t.ctx.dbRead, 'select snapshot from decision_revisions where decision_id = $1 and substance = $2 order by created_at desc, id desc limit 1', [row.id, pinned.v]));
  const s = then ? swapped(recordParts(keptRecord(then.snapshot)), recordParts(now)) : { swaps: [], more: 0, places: [] };
  const ended = ENDED[row.status as Decision['status']];
  const by = now?.supersededBy ? ` by ${now.supersededBy.ref} (${now.supersededBy.title})` : '';
  return {
    tag: 'Decision',
    title: row.title,
    says: ended ? `A decision was ${ended}` : 'A decision changed',
    swaps: s.swaps,
    meta: `${ended ? `It was ${ended}${by}${at ? ` ${dayAt(at)}` : ''}.${s.places.length ? ` ${changedText(undefined, s.places)}` : ''}` : changedText(at, s.places)}${moreText(s, 'the whole decision')}`,
    ...open,
  };
}

async function itemChange(t: Telling, m: Moved): Promise<FootingChange> {
  const { id, v } = m.now.items![0]!;
  const f = await findItem(t.ctx, t.p, m.name).catch(() => undefined);
  const above = t.item.links.some((l) => l.rel === 'waits-on' && l.target === id) ? 'Work this waits on' : 'The work above this';
  const body = async (b: string | null | undefined): Promise<{ text: string; at?: Date }> => (b ? ((await maybe<{ text: string; at: Date }>(t.ctx.dbRead, 'select text, created_at as at from item_bodies where id = $1', [b])) ?? { text: '' }) : { text: '' });
  const [was, now] = f ? await Promise.all([body(t.footing.items.find((i) => i.id === id)?.v), body(v)]) : [undefined, undefined];
  const s = was && now ? swapped([['its text', was.text]], [['its text', now.text]]) : { swaps: [], more: 0, places: [] };
  const ws = f && (await workspaceById(t.ctx.dbRead, f.item.workspaceId));
  return { tag: above === 'The work above this' ? 'Work above' : 'Waits on', title: f?.item.title ?? m.name, says: `${above} changed`, swaps: s.swaps, meta: `${changedText(now?.at, s.places.filter((x) => x !== 'its text'))}${moreText(s, 'its text')}`, ...(ws ? { open: { name: m.name, href: itemHref(ws.slug, m.name) } } : {}) };
}

/** How many versions of a document are read back to find the words a box had: a picture edited more since says only that it changed. */
const VERSIONS_BACK = 20;

/** What a box says, as the parts its hash is made of. */
type Box = Parameters<typeof boxHash>[0];
const boxParts = (n: Box): Part[] => [
  ['its name', n.name],
  ['its text', [n.subtitle, n.description, n.value, n.note, ...n.bullets, ...n.facts.map((x) => [x.label, x.value].filter(Boolean).join(': '))].filter(Boolean).join('\n\n')],
];

async function boxChange(t: Telling, m: Moved): Promise<FootingChange> {
  const { id, v } = m.now.boxes![0]!;
  const pinned = t.footing.boxes.find((b) => b.id === id)?.v;
  const at = await maybe<{ box: string; doc: string; name: string; doc_id: string; ws: string; gone: Date | null }>(t.ctx.dbRead, 'select t.name as box, d.slug as doc, d.name, d.id as doc_id, w.slug as ws, t.deleted_at as gone from things t join documents d on d.id = t.home_id join workspaces w on w.id = d.workspace_id where t.id = $1', [id]);
  if (!at) return { tag: 'Drawing', title: m.name, says: 'A drawing changed', swaps: [], meta: 'Changed since.' };
  // The newest version saved by the approval, and those after it: a verdict since may have moved the pin to one of them.
  const versions = await t.ctx.dbRead.query<{ yaml: string; imports: ImportMap; at: Date }>(
    'select yaml, imports, created_at as at from versions where document_id = $1 and created_at >= coalesce((select max(created_at) from versions where document_id = $1 and created_at <= $2::timestamptz), $2::timestamptz) order by created_at desc limit $3',
    [at.doc_id, t.footing.at, VERSIONS_BACK],
  );
  let now: Box | undefined;
  let was: Box | undefined;
  let since: Date | undefined;
  for (const x of versions) {
    const n = loadStored(x.yaml, x.imports).model?.nodes.get(at.box);
    const hash = n && boxHash(n);
    if (hash !== undefined && hash === pinned) {
      was = n;
      break;
    }
    now ??= n;
    if (at.gone ? !n : hash === v) since = x.at;
  }
  const open = { open: { name: at.name, href: `/w/${encodeURIComponent(at.ws)}/${encodeURIComponent(at.doc)}` } };
  const title = `${(at.gone ? was : now)?.name ?? at.box}, on ${at.name}`;
  if (at.gone) return { tag: 'Drawing', title, says: 'A box was taken off a drawing', swaps: [], meta: `It left the drawing ${dayAt(at.gone)}.`, ...open };
  const s = was && now ? swapped(boxParts(was), boxParts(now)) : { swaps: [], more: 0, places: [] };
  return { tag: 'Drawing', title, says: 'A box on a drawing changed', swaps: s.swaps, meta: `${changedText(since, s.places)}${moreText(s, 'the box')}`, ...open };
}

function codeChange(m: Moved): FootingChange {
  const { boxes, by } = m.code ?? { boxes: [], by: [] };
  return { tag: 'New code', title: m.name.split('/').slice(1).join('/'), says: 'New code was released under this', swaps: [], meta: `It changed the code behind ${listed(boxes.map((b) => b.replace(/^\S+ box /, '')))}, with ${listed(by)}.` };
}

/** One rule, as its record names it; a rule whose record is gone by the title its edition kept. */
async function ruleChange(t: Telling, c: RuleChange, row: PlacedRow | undefined, names: ReadonlyMap<string, string>): Promise<FootingChange> {
  const line = (c.now ?? c.was)!;
  const open = row ? await recordOpen(t, row) : {};
  const title = row?.title ?? line.title;
  if (!c.was) return { tag: 'New rule', title, says: 'A rule was added', swaps: [{ now: whole(line.position.line) }], meta: [t.alone ? bindingText(line.position) : '', row ? acceptedText(t, row, names) : ''].filter(Boolean).join(' '), ...open };
  if (!c.now) return { tag: 'Dropped', title, says: 'A rule was dropped', swaps: [{ was: [{ t: line.position.line, own: true }] }], meta: c.held ? 'Another rule clashes with it, so it holds nobody here until that is settled.' : 'It is no longer a rule here.', ...open };
  const at = row && (await sinceOf(t, row.id));
  const worded = c.was.position.line !== c.now.position.line;
  const swaps = [...(worded ? [swapOf(c.was.position.line, c.now.position.line)] : []), ...(bindingText(c.was.position) === bindingText(c.now.position) ? [] : [swapOf(bindingText(c.was.position), bindingText(c.now.position))])];
  return { tag: worded ? 'Reworded' : 'Changed', title, says: worded ? 'A rule was reworded' : 'A rule changed', swaps, meta: changedText(at, []), ...open };
}

/** The rules that changed, less those the reader may not read, which are counted. */
async function ruleChanges(t: Telling, m: Moved, told: ReadonlySet<string>): Promise<{ list: ((alone: boolean) => Promise<FootingChange>)[]; hidden: number }> {
  const pinned = t.footing.standard!;
  const r = await rulesSince(t.ctx.dbRead, t.p.orgId, pinned, m.now.standard!.v);
  const ws = await workspaceById(t.ctx.dbRead, t.item.workspaceId);
  const open = ws ? { open: { name: 'the rules', href: `/w/${encodeURIComponent(ws.slug)}/standard` } } : {};
  if (r.first !== undefined) return { list: [async () => ({ tag: 'New rules', title: 'The first rules for this work were published', says: 'The first rules for this work were published', swaps: [], meta: `${r.first} ${r.first === 1 ? 'rule holds' : 'rules hold'} it now.`, ...open })], hidden: 0 };
  const reader = await standardReader(t.ctx.dbRead, t.p);
  const seen = r.changes.filter((c) => readsLine(reader, pinned.scope, (c.now ?? c.was)!));
  const left = seen.filter((c) => !told.has((c.now ?? c.was)!.record));
  // Every line that moved reads as it did: an edition moved it and another moved it back.
  if (!r.changes.length) return { list: [async () => ({ tag: 'Rules', title: 'The rules for this work were published again', says: 'The rules for this work were published again', swaps: [], meta: 'Each rule says what it said when this was approved.', ...open })], hidden: 0 };
  const rows = new Map((await placedByIds(t.ctx.dbRead, t.p.orgId, left.map((c) => (c.now ?? c.was)!.record))).map((x) => [x.id, x]));
  const names = await people(t.ctx, [...rows.values()].map((x) => x.accepted_by));
  return { list: left.map((c) => (alone: boolean) => ruleChange({ ...t, alone }, c, rows.get((c.now ?? c.was)!.record), names)), hidden: r.changes.length - seen.length };
}

/** Whether the reader gave the approval the item rests on. */
async function approvedBy(ctx: AppContext, p: Principal, item: ItemState): Promise<boolean> {
  const row = await maybe<{ actor_id: string | null; actor_kind: string }>(ctx.dbRead, "select actor_id, actor_kind from item_events where item_id = $1 and type = 'moved' and data ? 'pin' order by position desc limit 1", [item.id]);
  return row?.actor_id === p.userId;
}

/** What changed under a stale item since its approval, for its page; undefined when nothing did. */
export async function footingChanges(ctx: AppContext, p: Principal, item: ItemState): Promise<FootingChanges | undefined> {
  const { footing } = item;
  if (!footing) return undefined;
  const open = new Set((await accessibleWorkspaces(ctx.dbRead, p)).map((w) => w.id));
  const { moved, hidden } = await movedUnder({ ...ctx, db: ctx.dbRead }, item, open);
  if (!moved.length && !hidden) return undefined;
  const t: Telling = { ctx, p, item, footing, open, mine: await approvedBy(ctx, p, item), alone: false };
  const ids = moved.flatMap((m) => (m.now.records ?? []).map((r) => r.id));
  const rows = new Map((await placedByIds(ctx.dbRead, p.orgId, ids)).map((r) => [r.id, r]));
  const names = await people(ctx, [...rows.values()].map((r) => r.accepted_by));
  const rules = moved.find((m) => m.now.standard);
  // A record that changed and is a rule too is told once, as the record the item names.
  const said = rules ? await ruleChanges(t, rules, new Set(ids)) : { list: [], hidden: 0 };
  const things = moved.flatMap((m): Promise<FootingChange>[] => {
    const row = rows.get(m.now.records?.[0]?.id ?? '');
    return row ? [recordChange(t, m, row, names)] : m.now.items ? [itemChange(t, m)] : m.now.boxes ? [boxChange(t, m)] : m.now.shipped ? [Promise.resolve(codeChange(m))] : [];
  });
  const alone = things.length + said.list.length + hidden + said.hidden === 1;
  const [list, read] = await Promise.all([Promise.all([...things, ...said.list.map((tell) => tell(alone))]), markOf(ctx.dbRead, p.orgId, footing.standard, moved)]);
  return { list, hidden: hidden + said.hidden, read, mine: t.mine };
}
