/**
 * The backstory Sprout sums an item up from: when it was written down, the
 * bigger work it is part of, the decisions it rests on, what a person
 * answered on it last, and what the open question on it asks, with the
 * choice whoever asked would make. All of it is what this reader may see,
 * and none of it moves with the clock alone.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { reach, recordUrl, requireDecision } from '../decisions/read.ts';
import { refOf } from '../decisions/repo.ts';
import { dayOf } from '../day.ts';
import { findItem, type Found } from '../tracking/access.ts';
import { ownerKey, ownerLabels } from '../tracking/owner.ts';
import type { EventData, Question } from '../tracking/state.ts';
import { bodyOf, type Card } from '../tracking/read.ts';
import { relatedOf } from '../tracking/related.ts';
import { aboutOf } from './explain-write.ts';
import { PICKED, type Named } from './summary-words.ts';

/** How much is read of what the bigger work is for, of each record's two parts, and of a question. */
const PARENT_MAX = 1_500;
const CONTEXT_MAX = 4_000;
const DECISION_MAX = 6_000;
const QUESTION_MAX = 1_200;
/** The most records read: the ones it was made from come first. */
const RECORDS = 3;
/** How many of the questions a person answered last are told. */
const ANSWERED = 2;

const KEY = /\b[A-Z][A-Z0-9]{1,11}-\d+\b/g;

/** Text with each link as its words alone, so an address never takes the room of what is said. */
export const unlinked = (text: string): string => text.replace(/\[\[(?:[a-z]+:)?([^\]|]+)(?:\|[^\]]*)?\]\]/g, '$1').replace(/\[([^\]]*)\]\([^)\s]*\)/g, '$1');

/** The things the facts name, each numbered when it is first said. */
export class Names {
  readonly all: Named[] = [];
  private readonly at = new Map<string, number>();
  /** A thing by its number and its title. */
  say(key: string, title: string, url: string): string {
    if (!this.at.has(key)) this.at.set(key, this.all.push({ title, url }));
    return `[${this.at.get(key)}] ${title}`;
  }
  /** Words with each key they hold put as its number, and the item's own key as "this". */
  numbered(text: string, own: string): string {
    return text.replace(KEY, (key) => (key === own ? 'this' : this.at.has(key) ? `[${this.at.get(key)}]` : key));
  }
}

/** The bigger work it is part of: its name, how far it has come, and what it is for. */
async function parentFacts(ctx: AppContext, p: Principal, card: Card, names: Names): Promise<string[]> {
  const up = card.related.chain.at(-1);
  const f = up && (await findItem(ctx, p, up.key).catch(() => undefined));
  if (!up || !f) return [];
  const [body, related] = await Promise.all([bodyOf(ctx, f.item), relatedOf(ctx, p, f, 0)]);
  const about = unlinked(aboutOf(body)).slice(0, PARENT_MAX);
  return [`It is part of bigger work: ${names.say(up.key, up.title, up.url)}. ${related.partsDone} of the ${related.partsTotal} parts of that work are done.`, ...(about ? ['What that bigger work is for:', about] : [])];
}

/** The records it was made from, then the ones its questions and its own words name: why each was decided, and what. */
async function recordFacts(ctx: AppContext, p: Principal, card: Card, said: readonly string[], names: Names): Promise<string[]> {
  const linked = card.related.links.filter((g) => g.label === 'Decisions').flatMap((g) => g.targets.map((t) => t.text));
  const keys = [...linked, ...said.flatMap((t) => t.match(KEY) ?? [])];
  if (!keys.length) return [];
  const held = new Set((await reach(ctx, p)).registries.map((g) => g.prefix));
  const wanted = [...new Set(keys)].filter((k) => held.has(k.slice(0, k.lastIndexOf('-')))).slice(0, RECORDS);
  const read = await Promise.all(wanted.map((k) => requireDecision(ctx, p, k, 'viewer').catch(() => undefined)));
  return read.flatMap((d) => {
    if (!d) return [];
    const [context, decision] = [unlinked(d.row.context).trim().slice(0, CONTEXT_MAX), unlinked(d.row.decision).trim().slice(0, DECISION_MAX)];
    return [
      `A decision it rests on: ${names.say(refOf(d.row), d.row.title, recordUrl(d.workspace, refOf(d.row)))}, ${d.row.status}${d.row.decided_on ? `, decided on ${d.row.decided_on}` : ''}.`,
      ...(context ? ['Why that was decided:', context] : []),
      ...(decision ? ['What was decided there:', decision] : []),
    ];
  });
}

type Asked = Extract<EventData, { type: 'asked' }>;
type Answered = Extract<EventData, { type: 'answered' }>;
interface AnsweredRow {
  readonly at: Date;
  readonly actor_id: string | null;
  readonly asked: Asked;
  readonly answered: Answered;
}

/** The questions a person answered last, the newest first. A step they did is not one: its press decides nothing. */
const answeredOn = (ctx: AppContext, itemId: string): Promise<AnsweredRow[]> =>
  ctx.dbRead.query<AnsweredRow>(
    `select a.at, a.actor_id, q.data as asked, a.data as answered from item_events a
       join item_events q on q.item_id = a.item_id and q.type = 'asked' and q.data ->> 'id' = a.data ->> 'asked'
      where a.item_id = $1 and a.type = 'answered' and q.data ->> 'step' is null order by a.position desc limit ${ANSWERED}`,
    [itemId],
  );

/** What was decided on the item itself: each question, and what its answer chose. */
async function answeredFacts(ctx: AppContext, rows: readonly AnsweredRow[]): Promise<string[]> {
  const people = await ownerLabels(ctx.dbRead, rows.flatMap((r) => (r.actor_id ? [{ kind: 'user' as const, id: r.actor_id }] : [])));
  return rows.flatMap(({ at, actor_id, asked, answered }) => {
    const picks = [...new Set([...(answered.picks ?? []), ...(answered.answer ? [answered.answer] : [])])];
    const chose = picks.map((label) => [label, asked.choices?.find((c) => c.label === label)?.line].filter(Boolean).join(': '));
    const words = [...chose, ...(answered.text ? [answered.text] : [])].map((w) => unlinked(w).replace(/\s+/g, ' ').slice(0, QUESTION_MAX));
    if (!words.length) return [];
    return [`A question was answered on ${dayOf(at)}${actor_id ? ` by ${people.get(`user:${actor_id}`) ?? 'a person'}` : ''}: ${unlinked(asked.text).replace(/\s+/g, ' ').slice(0, QUESTION_MAX)}`, `The answer, which now holds: ${words.join(' ')}`];
  });
}

const whoAsked = (q: Question): string => (q.agent ? 'an agent' : q.by ? 'a person' : 'the hub');

/** Each open question or step: what it asks and of whom, and each choice, with the one whoever asked would make and why. */
export async function askedFacts(ctx: AppContext, f: Found): Promise<string[]> {
  const people = await ownerLabels(ctx.dbRead, f.item.questions.flatMap((q) => q.to));
  return f.item.questions.flatMap((q) => {
    const text = unlinked(q.text).replace(/\s+/g, ' ').slice(0, QUESTION_MAX);
    const to = q.to.flatMap((o) => people.get(ownerKey(o)) ?? []);
    if (q.step) return [`A step only a person can do is open: ${text}`];
    const pick = q.choices?.find((c) => c.pick);
    return [
      `A question is open. Asked by ${whoAsked(q)}${to.length ? `, for ${to.join(' or ')} to answer` : ''}: ${text}`,
      ...(q.why ? [`Why it is asked now: ${unlinked(q.why)}`] : []),
      ...(q.choices ?? []).map((c) => `- a choice, ${c.label}: ${unlinked([c.line, c.then].filter(Boolean).join(' '))}`),
      ...(pick ? [`${PICKED} ${pick.label}.${pick.because ? ` Why: ${unlinked(pick.because)}` : ''}`] : []),
    ];
  });
}

/** Where the item came from: the day it was written down, the bigger work, the decisions it rests on, and what was decided on it since. */
export async function storyFacts(ctx: AppContext, p: Principal, f: Found, card: Card, body: string, names: Names): Promise<string[]> {
  const [parent, answered] = await Promise.all([parentFacts(ctx, p, card, names), answeredOn(ctx, f.item.id)]);
  const said = [...f.item.questions.map((q) => q.text), ...answered.map((r) => r.asked.text), body];
  return [`It was written down on ${card.filed}.`, ...parent, ...(await recordFacts(ctx, p, card, said, names)), ...(await answeredFacts(ctx, answered))];
}
