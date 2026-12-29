/**
 * The facts Sprout sums an item up from, and their print. They are what the
 * reader may see of the item, said the same to everyone who sees as much:
 * nothing in them is about the reader, and nothing in them moves with the
 * clock alone, such as an age or a forecast. So two readers share one
 * summary, and a summary stays true for as long as the print does. Each
 * thing they name has a number, which the page draws as a link.
 */
import { startingWords } from '@vantage/layout';
import type { AppContext } from '../context.ts';
import { dayOf } from '../day.ts';
import { sha256 } from '../crypto.ts';
import { namesIn } from '../auth/address.ts';
import type { Principal } from '../auth/principal.ts';
import type { Found } from '../tracking/access.ts';
import { claimHolds } from '../tracking/liveness.ts';
import { partsText, valueText } from '../tracking/goal.ts';
import { HIDDEN, pathFor } from '../tracking/path.ts';
import { bodyOf, cardOf, notes, type Card } from '../tracking/read.ts';
import { itemPlan } from '../tracking/schedule.ts';
import { startingOf } from '../tracking/starting.ts';
import { restOf } from '../tracking/worked.ts';
import { recordUrl, requireDecision } from '../decisions/read.ts';
import { splitOf, type SplitAt, type SplitRow } from '../web/item-epic.ts';
import { nameOf } from '../web/people.ts';
import { itemUrl } from '../web/work-views.ts';
import { reached } from '../tracking/budget.ts';
import { aboutOf, linkedFacts } from './explain-write.ts';
import type { Named } from './summary-words.ts';

/** Moves every print when what the facts say, or how Sprout is asked, changes. */
const SHAPE = 2;
/** The most parts read, and how many of each group are named. */
const PARTS = 200;
const NAMED = 12;
const NOTES = 3;
const NOTES_READ = 10;
const NOTE_MAX = 600;
const QUESTION_MAX = 400;
const WAY_MAX = 12;

export interface SummaryFacts {
  readonly text: string;
  readonly names: readonly Named[];
  readonly print: string;
}

/** The things the facts name, each numbered when it is first said. */
class Names {
  readonly all: Named[] = [];
  private readonly at = new Map<string, number>();
  /** A thing by its number and its title. */
  say(key: string, title: string, url: string): string {
    if (!this.at.has(key)) this.at.set(key, this.all.push({ title, url }));
    return `[${this.at.get(key)}] ${title}`;
  }
  /** Words with each key they hold put as its number, and the item's own key as "this". */
  numbered(text: string, own: string): string {
    return text.replace(/\b[A-Z][A-Z0-9]{1,9}-\d+\b/g, (key) => (key === own ? 'this' : this.at.has(key) ? `[${this.at.get(key)}]` : key));
  }
}

/** What each group of an item's parts is, in the facts' words. */
const GROUP: Readonly<Record<SplitAt, string>> = { working: 'being worked on now', next: 'started, and next in line', ready: 'ready to start, with nobody on them', later: 'waiting for something', yours: 'waiting for a person', aside: 'set aside', shipped: 'shipped, which is done', dropped: 'dropped' };

/** Where its parts stand: how many of each, then the ones a reader would ask about, by name. */
async function partFacts(ctx: AppContext, p: Principal, f: Found, card: Card, names: Names): Promise<string[]> {
  const rel = card.related;
  if (!rel.partsTotal || card.goal) return [];
  const open = card.class !== 'done' && card.class !== 'parked';
  const plan = open && rel.partsDone < rel.partsTotal ? await itemPlan(ctx, p, f) : undefined;
  const go = f.item.go;
  const whole = rel.chain.length > 0 && (card.holders.length > 0 || (!!go && !go.paused && go.held !== 'right'));
  // Read as nobody in particular: no part is the reader's, and no press is offered.
  const split = plan ? splitOf({ card, parts: plan.parts, schedule: plan.schedule, steps: [], starts: false, asks: false, whole }) : undefined;
  if (!split) return [`It has ${rel.partsTotal} parts, and ${rel.partsDone} of ${rel.partsTotal} have shipped.`];
  const where = new Map(rel.parts.map((x) => [x.key, x]));
  const urls = new Map([...split.groups, ...split.folds].flatMap((g) => g.rows.map((r) => [r.url, r.key] as const)));
  const line = (r: SplitRow): string => {
    const after = (r.after ?? []).map((a) => (a.url ? names.say(urls.get(a.url) ?? a.url, a.title, a.url) : a.title));
    const says = [r.chip, after.length ? `it waits for ${after.join(' and ')}` : undefined, r.says].filter(Boolean).join('; ');
    return `  - ${names.say(r.key, r.title, r.url)}${says ? `: ${says}` : ''}`;
  };
  const byKey = (a: SplitRow, b: SplitRow): number => a.key.localeCompare(b.key, 'en', { numeric: true });
  const since = (r: SplitRow): string => where.get(r.key)?.since ?? '';
  const last = split.folds.find((g) => g.at === 'shipped');
  return [
    `Its parts: ${split.total} in all. ${[last, ...split.groups, ...split.folds.filter((g) => g !== last)].flatMap((g) => (g ? [`${g.n} ${GROUP[g.at]}`] : [])).join('; ')}.`,
    ...split.groups.flatMap((g) => [`Parts ${GROUP[g.at]} (${g.n}):`, ...[...g.rows].sort(byKey).slice(0, NAMED).map(line)]),
    // What shipped last says where the work has got to.
    ...(last ? ['The newest parts that shipped:', ...[...last.rows].sort((a, b) => since(b).localeCompare(since(a)) || byKey(a, b)).slice(0, 4).map((r) => `  - ${names.say(r.key, r.title, r.url)}, on ${since(r)}`)] : []),
    ...(split.spend ? ['The spend limit is reached, so parts that were started wait in line for it.'] : []),
  ];
}

/** What its own open questions wait for: an answer, or a step someone does. The path counts both as a question. */
function askedLines(f: Found): string[] {
  const qs = f.item.questions;
  return [...(qs.some((q) => !q.step) ? ['It waits for an answer to its open question.'] : []), ...(qs.some((q) => q.step) ? ['It waits for a person to do its open step.'] : [])];
}

/** What it cannot finish before: people's answers and approvals, days, other work, and, where some of it has yet to start, the house's spend limit. Each is said as nobody in particular. */
async function wayFacts(ctx: AppContext, p: Principal, f: Found, names: Names, starts: boolean): Promise<string[]> {
  const { path, items } = await pathFor(ctx, p, f);
  if (path.done) return [];
  const own = f.item.id;
  const name = (id: string): string => {
    const it = items.get(id);
    return it?.visible ? names.say(it.key, it.title, itemUrl(it.workspace, it.key)) : HIDDEN;
  };
  const otherLine = (id: string): string => {
    const it = items.get(id);
    return `Other work must ship first: ${name(id)}${it ? `, ${it.started ? `under way${it.holder ? `, with ${it.holder}` : ''}` : 'which nobody has started'}` : ''}.`;
  };
  const decisionLine = async (key: string): Promise<string> => {
    const d = /^conflicts\//.test(key) ? undefined : await requireDecision(ctx, p, key, 'viewer').catch(() => undefined);
    return `A decision must be made first${d ? `: ${names.say(key, d.row.title, recordUrl(d.workspace, key))}` : ''}.`;
  };
  // The house's own limit holds everyone's agents, and its space's holds the builders there; a person's own is theirs alone, so it is left out.
  const spent = starts ? await reached(ctx.dbRead, f.item.orgId, { spaceId: f.item.workspaceId }) : undefined;
  const lines: string[] = spent?.whose === 'house' ? ["The spend limit for everyone's agents is reached, so no agent starts more of it until that lifts."] : spent ? ["The limit on what agents may spend building in its space is reached, so no agent starts more of it until that resets or an admin raises it."] : [];
  for (const s of path.person) {
    if (s.kind === 'handout' || (s.kind === 'held' && s.id === own)) continue;
    if (s.kind === 'record') {
      lines.push(await decisionLine(s.name));
    } else if (s.kind === 'question') lines.push(...(s.id === own ? askedLines(f) : [`${name(s.id)} waits for ${s.step ? 'a person to do its step' : "a person's answer"}.`]));
    else if (s.kind === 'gate') lines.push(s.id === own ? "It waits for a person's approval." : `${name(s.id)} waits for a person's approval.`);
    else if (s.kind === 'held') lines.push(`${s.by} works on ${name(s.id)} by hand.`);
    else lines.push(`${s.id === own ? 'It' : name(s.id)} starts on ${s.day}.`);
  }
  const said = new Set(path.person.flatMap((s) => ('id' in s ? [s.id] : [])));
  // Work made of parts may wait on something too. That holds none of its parts, so the path leaves it out.
  for (const w of items.get(own)?.leaves.length ? items.get(own)!.waits : []) {
    if (w.kind === 'record') lines.push(await decisionLine(w.name));
    else if (w.kind === 'outside') lines.push(`It waits on something outside this hub: ${w.name}.`);
    else if (items.get(w.id)?.open !== false) lines.push(otherLine(w.id));
  }
  // Its own parts are told apart above; what is left on the path is work outside it.
  const mine = new Set([own, ...(items.get(own)?.leaves ?? [])]);
  for (const x of path.lanes.flatMap((l) => l.steps)) {
    const it = items.get(x.id);
    if (!x.need || x.why === 'started' || !it || said.has(x.id) || mine.has(x.id) || (it.leaves.length > 0 && it.leaves.every((id) => mine.has(id)))) continue;
    lines.push(otherLine(x.id));
  }
  for (const o of path.outside) lines.push(`${o.for === own ? 'It' : name(o.for)} waits on something outside this hub: ${o.name}.`);
  if (!lines.length) return ['What is in its way: nothing.'];
  const all = [...new Set(lines)].sort();
  return [`What it cannot finish before (${all.length}):`, ...all.slice(0, WAY_MAX).map((l) => `- ${l}`)];
}

/** Who is on it now, and where its own start stands. */
async function handFacts(ctx: AppContext, f: Found, card: Card): Promise<string[]> {
  if (card.class === 'done' || card.class === 'parked') return [];
  const s = f.item;
  if (s.claim && (await claimHolds(ctx.dbRead, s.orgId, s.claim))) return ['An agent works on it now.'];
  if (card.holders.length) return [`${card.holders.join(' and ')} ${card.holders.length === 1 ? 'works' : 'work'} on it.`];
  const own = (await startingOf(ctx, ctx.dbRead, s.orgId, [s.id])).get(s.id)?.starting;
  // Its place in the line moves with other work, so only what it waits for is said.
  if (own) return [own.step === 'line' ? `It was started, and waits until ${own.why === 'spend' ? 'the spend limit allows it' : 'a builder is free'}.` : `${startingWords(own)}.`];
  return card.goal || card.related.partsTotal ? [] : ['Nobody is on it now.'];
}

/** A goal's numbers. */
function goalFacts(card: Card): string[] {
  const g = card.goal;
  if (!g) return [];
  const m = g.measure;
  return [
    `Its progress: ${partsText(g)}.`,
    ...(m.target !== undefined ? [`Its measure: ${m.current !== undefined ? valueText(m.current, m.unit) : 'no value yet'}, toward ${valueText(m.target, m.unit)}, from ${valueText(m.baseline ?? 0, m.unit)}.`] : []),
    ...(g.period ? [`It runs from ${g.period.start} to ${g.period.end}.`] : []),
    ...(g.children.total ? [`Goals under it: ${g.children.total}.`] : []),
    ...(g.toward.total ? [`Work toward it: ${g.toward.total} items, ${g.toward.done} done.`] : []),
  ];
}

/** Words with each address in them as the name its person goes by. */
async function peopleNamed(ctx: AppContext, orgId: string, text: string): Promise<string> {
  const found = new Set<string>();
  namesIn(text, (a) => (found.add(a.toLowerCase()), a));
  if (!found.size) return text;
  const rows = await ctx.dbRead.query<{ email: string; name: string }>("select lower(email) as email, display_name as name from users where org_id = $1 and lower(email) = any($2::text[]) and btrim(coalesce(display_name, '')) <> ''", [orgId, [...found]]);
  const names = new Map(rows.map((r) => [r.email, r.name]));
  return namesIn(text, (a) => names.get(a.toLowerCase()) ?? nameOf(a));
}

/** What a person or an agent noted. The hub's own notes, and words meant for a run, say nothing of the work; who wrote a note, when, and the move it came with are said elsewhere. */
function noteOf(line: string): string | undefined {
  const [, head, words] = /^###([^\n]*)\n+([\s\S]*)$/.exec(line) ?? [];
  if (!words || / the hub \(note /.test(head!) || /^To (run \S+|its next run): /.test(words)) return undefined;
  return words.replace(/^Moved from [^:.\n]* to [^:.\n]*[:.]\s*/, '').trim().slice(0, NOTE_MAX) || undefined;
}

/** An item as Sprout reads it to sum it up, for this reader and everyone who sees as much of it. */
export async function summaryFacts(ctx: AppContext, p: Principal, f: Found): Promise<SummaryFacts> {
  const s = f.item;
  const [card, body, newest] = await Promise.all([cardOf(ctx, p, f, PARTS), bodyOf(ctx, s), notes(ctx, f, { limit: NOTES_READ })]);
  const names = new Names();
  const parts = await partFacts(ctx, p, f, card, names);
  const rel = card.related;
  // A limit on starting holds up only work with something left to start.
  const starts = rel.partsTotal ? rel.partsDone < rel.partsTotal : !card.holders.length && !(s.claim && (await claimHolds(ctx.dbRead, s.orgId, s.claim)));
  const way = card.goal || card.class === 'done' || card.class === 'parked' ? [] : await wayFacts(ctx, p, f, names, starts);
  for (const t of card.related.links.flatMap((g) => g.targets)) if (t.url) names.say(t.text, t.title ?? t.text, t.url);
  const lines = card.criteria ?? [];
  const met = lines.filter((c) => c.tick).length;
  const about = aboutOf(body);
  const said = newest.lines.flatMap((l) => noteOf(l) ?? []).slice(0, NOTES);
  const text = [
    `The work: ${card.title}`,
    `Its kind: ${card.kindName}${card.related.partsTotal && !card.related.chain.length && !card.goal ? ', an epic made of parts' : ''}.`,
    `Where it stands: ${restOf(f.kind.definition) === s.state ? 'Started, then paused' : card.stateText}, since ${dayOf(s.stateSince)}.`,
    ...goalFacts(card),
    ...(await handFacts(ctx, f, card)),
    ...(card.failed ? [`Its delivery failed at ${card.failed.stage} and sent it back: ${card.failed.what}`] : []),
    ...(card.stale ? ['Something it was approved on has changed since, so no agent takes it until its owner looks again.'] : []),
    ...s.questions.map((q) => `${q.step ? 'A step only a person can do is open' : 'A question is open'}: ${q.text.replace(/\s+/g, ' ').slice(0, QUESTION_MAX)}`),
    ...(about ? ['What it says it is for:', about] : []),
    ...(lines.length ? [`Its checks: ${met} of ${lines.length} are met.`, ...lines.map((c) => `- ${c.tick ? 'met' : 'not met yet'}: ${c.text}`)] : []),
    ...parts,
    ...way,
    ...(await linkedFacts(ctx, p, f, { parts: false })),
    ...(said.length ? ['Its newest notes:', ...said] : []),
  ].join('\n');
  const facts = await peopleNamed(ctx, s.orgId, names.numbered(text, s.key));
  return { text: facts, names: names.all, print: await sha256(`${SHAPE}\n${facts}\n${JSON.stringify(names.all)}`) };
}
