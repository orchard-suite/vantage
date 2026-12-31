/**
 * The facts Sprout explains an approval from, and their print: what the
 * change does, thing by thing, and the story of the work behind it as this
 * reader may see it, told as an item's summary tells it (summary-story.ts).
 * Nothing in them moves with the clock alone, so the words stay true until
 * the change or its work does. What the words must tell, each delete and
 * each new right, is worked out here, so no model decides it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { sha256 } from '../crypto.ts';
import { workKeys, type AskedChange } from '../catalog/approval-asked.ts';
import { counted, plannedGroups, plannedText, type PlannedGroup } from '../catalog/planned-words.ts';
import type { PlannedItem, PlannedThing } from '../catalog/reason-parts.ts';
import { findItem, type Found } from '../tracking/access.ts';
import { bodyOf, cardOf } from '../tracking/read.ts';
import { aboutOf } from './explain-write.ts';
import { peopleNamed } from './summary-facts.ts';
import { Names, storyFacts, unlinked } from './summary-story.ts';
import type { Named } from './summary-words.ts';

/** Moves every print when what the facts say, or how Sprout is asked, changes. */
const SHAPE = 1;
/** The most pieces of work read, and the most said of what each is for. */
const WORKS = 3;
const ABOUT_MAX = 3_000;
/** The most things of one group told by name, and the most of what one says. */
const TOLD = 12;
const THING_MAX = 300;
/** A group this small has each of its things told; a larger one is told by its count. */
const EACH = 3;
/** The most things told one by one, whatever their groups. */
const EACH_IN_ALL = 6;

/** Something the words must say. */
export interface Must {
  /** What it is called in the facts: a letter, never a number a count could be taken from. */
  readonly id: string;
  readonly says: string;
  /** Something goes away, for good or for a while, so the words must say it goes. */
  readonly gone: boolean;
  /** How many it stands for, when it stands for a whole group. */
  readonly count?: number;
}

/** What an approval's words are held to. */
export interface ApprovalHeld {
  readonly names: readonly Named[];
  readonly musts: readonly Must[];
  /** Whether any work behind it was found, and whether whoever asked said why. */
  readonly work: boolean;
  readonly why: boolean;
  /** The items the facts were read from, so the words leave with an item that is erased. */
  readonly items: readonly string[];
}

export interface ApprovalFacts {
  readonly text: string;
  readonly held: ApprovalHeld;
  readonly print: string;
}

const flat = (s: string, most = THING_MAX): string => unlinked(s).replace(/\s+/g, ' ').trim().slice(0, most);

/** What happens to a group, as the facts head it, and what one count of it is called. */
const GROUP: Readonly<Record<PlannedGroup, { readonly head: string; readonly counted: (n: number) => string; readonly must?: 'gone' | 'given' }>> = {
  removed: { head: 'Deleted, and does not come back', counted: (n) => `${counted(n, 'thing')} deleted`, must: 'gone' },
  replaced: { head: 'Deleted and then made again, so what it holds is lost and it is away for a while', counted: (n) => `${counted(n, 'thing')} deleted and made again`, must: 'gone' },
  lost: { head: 'Loses a right it has', counted: (n) => `${counted(n, 'right')} taken away`, must: 'gone' },
  given: { head: 'Gets a right it did not have', counted: (n) => `${counted(n, 'right')} given`, must: 'given' },
  changed: { head: 'Changed where it stands', counted: (n) => `${counted(n, 'thing')} changed` },
  made: { head: 'New', counted: (n) => `${counted(n, 'thing')} made` },
  taken: { head: 'Already there, and looked after from here on', counted: (n) => `${counted(n, 'thing')} taken in` },
};

const named = (t: PlannedThing): string => `${flat(t.title)}${t.about ? ` (${flat(t.about).toLowerCase()})` : ''}`;

/** One change in words: who may do what on what, or what the thing is and what moves in it. */
function changeText(i: PlannedItem): string {
  const a = i.access;
  if (a) return `${named(a.who)} ${i.act === 'remove' ? 'can no longer' : 'can'} ${flat(a.can)} ${named(a.on)}${a.in ? ` in ${flat(a.in)}` : ''}${a.wide ? `, which reaches wide: ${flat(a.wide)}` : ''}`;
  const kind = i.about ?? i.kind;
  const parts = (i.parts ?? []).slice(0, 8).map((p) => `${flat(p.title ?? p.name)}${p.was !== undefined || p.now !== undefined ? ` from ${flat(p.was ?? 'nothing')} to ${flat(p.now ?? 'nothing')}` : ''}${p.how === 'replaces' ? ', which is why it is made again' : ''}`);
  return `${flat(i.title ?? i.name)}${kind ? ` (${flat(kind).toLowerCase()})` : ''}${parts.length ? `: ${parts.join('; ')}` : ''}`;
}

/** What the change does, a group at a time, and what of it the words must tell. */
function changeFacts(c: AskedChange): { lines: string[]; musts: Must[] } {
  const groups = plannedGroups(c.planned);
  const held = groups.filter(([g]) => GROUP[g].must);
  const each = held.filter(([, items]) => items.length <= EACH).reduce((n, [, items]) => n + items.length, 0) <= EACH_IN_ALL;
  const musts: Must[] = [];
  const must = (g: PlannedGroup, says: string, count?: number): void => void musts.push({ id: String.fromCharCode(97 + musts.length), says, gone: GROUP[g].must === 'gone', ...(count === undefined ? {} : { count }) });
  for (const [g, items] of held) {
    if (items.length === 1 || (each && items.length <= EACH)) for (const i of items) must(g, `${GROUP[g].head}: ${changeText(i)}`);
    else must(g, `${GROUP[g].head}: ${GROUP[g].counted(items.length)}`, items.length);
  }
  const lines = groups.flatMap(([g, items]) => [
    `${GROUP[g].head} (${items.length}):`,
    ...items.slice(0, TOLD).flatMap((i) => [`- ${changeText(i)}`, ...(i.detail ? [`  ${flat(i.detail)}`] : [])]),
    ...(items.length > TOLD ? [`- and ${items.length - TOLD} more like these`] : []),
  ]);
  return { lines, musts };
}

/** One piece of work behind the change: what it is for, where it stands, and the story of how it came to be. */
async function workFacts(ctx: AppContext, p: Principal, f: Found, names: Names): Promise<string[]> {
  const [card, body] = await Promise.all([cardOf(ctx, p, f, 1), bodyOf(ctx, f.item)]);
  const about = unlinked(aboutOf(body)).slice(0, ABOUT_MAX);
  const lines = [`The work behind this change: ${card.title}. Where it stands: ${card.stateText}.`, ...(about ? ['What that work says it is for:', about] : []), 'How that work came to be:', ...(await storyFacts(ctx, p, f, card, body, names))];
  return [names.numbered(lines.join('\n'), f.item.key)];
}

/** The work an approval names that this reader may open whole, the first few. */
export async function workBehind(ctx: AppContext, p: Principal, c: Pick<AskedChange, 'work'>): Promise<Found[]> {
  const found = await Promise.all(workKeys(c.work).slice(0, WORKS).map((k) => findItem(ctx, p, k).catch(() => undefined)));
  return found.filter((f): f is Found => !!f);
}

/** An approval as Sprout reads it to explain it, for this reader and everyone who sees as much of it. */
export async function approvalFacts(ctx: AppContext, p: Principal, c: AskedChange): Promise<ApprovalFacts> {
  const works = await workBehind(ctx, p, c);
  const names = new Names();
  const stories: string[] = [];
  // In turn, so each thing keeps the number it was first said by.
  for (const f of works) stories.push(...(await workFacts(ctx, p, f, names)));
  const { lines, musts } = changeFacts(c);
  const where = c.planned.where;
  const edits = c.planned.edits ?? [];
  const text = [
    `A change that waits for a yes or a no: ${flat(c.title)}. Nothing of it has run yet.`,
    ...(where ? [`Where it lands: ${flat(where.name)}${where.live ? ', which people use' : ''}.`] : []),
    ...(c.asker ? [`Who asks: ${flat(c.asker)}.`] : []),
    c.why ? `Why it is asked, in the words of whoever asks: ${flat(c.why, 600)}` : 'Whoever asks did not say why.',
    `What it does, in one line: ${plannedText(c.planned)}`,
    ...lines,
    ...(edits.length ? ['The edits that bring it about, which are not changes of their own:', ...edits.slice(0, TOLD).map((e) => `- ${flat(e.title)}${e.says ? `: ${flat(e.says)}` : ''}`)] : []),
    ...(stories.length ? stories : [c.work.length ? 'It names work, and nothing of that work can be read here.' : 'It names no work item, so nobody wrote down where it came from.']),
    ...(musts.length ? ['The words must tell each of these:', ...musts.map((m) => `- ${m.id}) ${m.says}`)] : []),
  ].join('\n');
  // The model reads the facts between two marks, so no word in them may close them.
  const facts = (await peopleNamed(ctx, p.orgId, text)).replace(/<\/?card>/gi, '');
  const held: ApprovalHeld = { names: names.all, musts, work: works.length > 0, why: !!c.why, items: works.map((f) => f.item.id) };
  return { text: facts, held, print: await sha256(`${SHAPE}\n${facts}\n${JSON.stringify(names.all)}`) };
}
