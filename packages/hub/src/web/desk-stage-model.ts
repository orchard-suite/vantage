/**
 * The Desk's review stage as data (VAN-5017): the selected row drawn on what
 * it changes, with its acts. A record shows the decision large and its whole
 * case: its sections and what it rests on; a conflict its fix; a question the question, the
 * item it is on, and the answer box; a proposal its changes as cards, old
 * to new; a move the item and the move that waits; a check the finished item
 * and what proves it. Prose a person wrote comes as `Prose`, rendered and
 * escaped by the hub. Pure, so the page in the browser reads it.
 */
import type { AskedFor } from '../tracking/came-words.ts';
import type { JobForAsker } from '../jobs/answers.ts';
import type { Act, ChangeCard, Ends } from '../desk/stage.ts';
import type { AskCard } from '../tracking/questions.ts';
import type { FixAlso, FixCard, FixPart } from './conflict-fix.ts';
import type { Asker, DeskRow, RowForm } from '../desk/queue.ts';
import { withCriterion } from '../tracking/criteria.ts';
import type { LineView } from './criteria-view.ts';
import type { Lane } from '../desk/words.ts';
import type { StackWords } from '../desk/stack.ts';
import type { PageNeed } from '../desk/needs.ts';
import type { ReviewCard } from '../review/contract.ts';
import type { GateFace } from '../desk/gates.ts';
import type { Repeat } from '../desk/repeats.ts';
import type { SproutPick } from '../sprout/desk-read.ts';
import type { StartsCard } from '../desk/starts-card.ts';
import type { CaseNote, Rest, Rests } from '../desk/record-case.ts';
import type { BatchRow } from '../decisions/batch.ts';
import type { DiffLine } from './record-view.ts';
import { NEW_WORK } from '../tracking/request-set-shape.ts';

export { NEW_WORK };
export type { BatchRow };

export type { Act, ChangeCard, Ends, Repeat, SproutPick };

/** Markdown a person wrote, as HTML the hub rendered: every key that resolves is a link, and nothing it holds runs. */
export interface Prose {
  readonly html: string;
}

/** How the item got here: the run that acted on it, its steps, time, and spend, and each step in words. */
export interface HistoryView {
  readonly id: string;
  readonly name: string;
  readonly steps: number;
  readonly ms: number;
  readonly spend: { readonly amount: number; readonly currency: string } | null;
  readonly events: readonly { readonly key: string; readonly what: string; readonly at: string }[];
}

export interface ItemView {
  readonly key: string;
  readonly title: string;
  readonly state: string;
  readonly href: string;
  readonly owner: string | null;
  readonly holders: readonly string[];
  readonly excerpt: string;
  readonly done: readonly LineView[];
  readonly history: HistoryView | null;
  /** Who asked for it, when the reader did not file it (VAN-5039). */
  readonly asked?: AskedFor;
  /** On an open request: the jobs that already do what it asks, as each stands for its asker (VAN-3155). */
  readonly jobs?: readonly JobForAsker[];
}

/** A record's whole case on its card (VANW-1179): its sections as prose, what it rests on, and the notes left on it. */
export interface RecordCaseView {
  readonly context: Prose | null;
  readonly consequences: Prose | null;
  readonly alternatives: readonly { readonly option: string; readonly body: Prose }[];
  readonly rests: Rests;
  readonly notes: readonly CaseNote[];
  readonly notesAll: number;
}

/** The standard's line a record adds when accepted. */
export interface PositionView {
  readonly binding: string;
  readonly line: string;
  readonly binds: readonly string[];
}

export type StageView = StageCore & {
  /** The one question the card asks, as its headline. */
  readonly ask: string;
  /** What Sprout's morning read picked on the card, and why, or that the card changed since; only where the person's Desk is read (VAN-5042 point 13). */
  readonly sprout?: SproutPick;
};

/** A stage without its question: what each kind of row draws. */
export type StageCore =
  | { readonly form: 'record'; readonly row: DeskRow; readonly lead: string; readonly rest: Prose | null; readonly case: RecordCaseView; readonly position: PositionView | null; readonly changes: readonly string[]; readonly acts: readonly Act[]; readonly revision?: { readonly why: string; readonly says: string | null; readonly diff: readonly DiffLine[]; readonly since: readonly DiffLine[] | null; readonly work?: { readonly rows: readonly Rest[]; readonly hidden: number } }; readonly card?: AskCard }
  | { readonly form: 'batch'; readonly row: DeskRow; readonly batch: string; readonly rows: readonly BatchRow[]; readonly acts: readonly Act[] }
  | { readonly form: 'conflict'; readonly row: DeskRow; readonly headline: readonly FixPart[]; readonly sure: 'sure' | 'leaning' | 'split' | null; readonly cards: readonly FixCard[]; /** The other challenges to the record that one ruling takes with this one. */ readonly also?: readonly FixAlso[]; /** It names one record: a better way than it, not a clash of two. */ readonly challenge?: true; readonly reason: Prose | null; readonly against: Prose | null; readonly waits: string | null; readonly acts: readonly Act[] }
  | ({ readonly form: 'question'; readonly row: DeskRow; readonly card: AskCard; readonly by: Asker; readonly at: string; readonly item: ItemView; readonly note: { readonly at: string; readonly prose: Prose; readonly lead: string } | null; readonly acts: readonly Act[] } & Ends)
  | ({ readonly form: 'proposal'; readonly row: DeskRow; readonly reason: string; readonly evidence: readonly string[]; readonly cards: readonly ChangeCard[]; readonly gone: readonly string[]; readonly stale: readonly string[]; readonly starts?: StartsCard; readonly item: ItemView; readonly acts: readonly Act[] } & Ends)
  | { readonly form: 'insight'; readonly row: DeskRow; readonly lead: string; readonly seen: readonly string[]; readonly about: ItemView | null; readonly acts: readonly Act[] }
  | ({ readonly form: 'move'; readonly row: DeskRow; readonly item: ItemView; readonly moves: readonly string[]; readonly acts: readonly Act[]; readonly repeat: Repeat | null; readonly opening: boolean } & Ends)
  | { readonly form: 'approval'; readonly row: DeskRow; readonly facts: readonly (readonly [string, string])[]; readonly reason: Prose | null; /** The reason is a plan, drawn as its own panel. */ readonly planned: boolean; /** Where the plan lands. */ readonly where?: { readonly name: string; readonly live: boolean }; readonly elsewhere: { readonly url: string; readonly source: string } | null; readonly acts: readonly Act[] }
  | { readonly form: 'gate'; readonly row: DeskRow; readonly gate: GateFace; readonly acts: readonly Act[] }
  | { readonly form: 'review'; readonly row: DeskRow; readonly review: ReviewCard; readonly acts: readonly Act[] }
  | { readonly form: 'mention'; readonly row: DeskRow; readonly mention: { readonly text: string; readonly documentName: string; readonly link: string }; readonly acts: readonly Act[] }
  | ({ readonly form: 'check'; readonly row: DeskRow; readonly item: ItemView; readonly run: { readonly summary: string; readonly proof: readonly string[] } | null; readonly proof: readonly string[]; readonly acts: readonly Act[] } & Ends);

/** One question asked of three or more items (VAN-5044): each item with its own answer, and one act that answers for them all. */
export interface StackView extends StackWords {
  readonly id: string;
  readonly lane: Lane;
  readonly who: Asker;
  readonly items: readonly { readonly row: string; readonly key: string; readonly title: string; readonly href: string; readonly meta?: string; readonly question: string }[];
}

/** One request of a set: who asked, the moves its reader may pick, and the one the agent picked. */
export interface SetItem {
  readonly row: string;
  readonly key: string;
  readonly title: string;
  readonly href: string;
  readonly asker?: string;
  /** The moves open on it, each with what it needs; the agent's pick carries its suggestion. */
  readonly acts: readonly Act[];
}

/** Requests that share one need (VAN-3155): the need, the one piece of work for all of them, and each request with its pick. */
export interface SetView {
  readonly id: string;
  readonly lane: Lane;
  /** The agent that read them together. */
  readonly who: Asker;
  readonly need: string;
  /** The work it named: an item, or new work by its title and type (`new:<type>`); none when it accepts none of them. */
  readonly work?: { readonly value: string; readonly title: string; readonly href?: string };
  /** The types of work the space files. */
  readonly kinds: readonly { readonly value: string; readonly name: string }[];
  readonly items: readonly SetItem[];
}

/** The stage for an open row, where it sits in its list; or the line that says nothing is open, or that the row stopped waiting. */
export type StageAt = { readonly stage: StageView; readonly at: number; readonly of: number; /** For a row about one item: the snooze choices of its workspace (VAN-3141). */ readonly snooze?: readonly string[] } | { readonly stack: StackView | SetView; /** The places its items take in the list, first to last. */ readonly at: number; readonly to: number; readonly of: number; /** The snooze choices every workspace of its items offers. */ readonly snooze: readonly string[] } | { readonly empty: true; readonly gone: boolean };

/** A move in the Inbox: the row it opens and that row's card, which take their place in the page the reader holds. */
export interface DeskCard {
  readonly open?: string;
  readonly stage: StageAt;
}

/** What the asker did, after their name. */
export const verbOf = (s: StageView): string =>
  s.form === 'conflict' && s.challenge ? 'found a better way than this record' : s.form === 'record' && s.row.what === 'clash' ? 'could not carry your change onto the record' : s.form === 'record' && s.row.what === 'revision' ? 'proposes a change to a record you rule on' : s.form === 'gate' && s.row.who.kind === 'hub' ? 'keeps this back until an admin says yes' : VERB[s.row.form];

const VERB: Record<RowForm, string> = {
  record: 'proposes a record you rule on',
  batch: 'drafted these records together for you to rule on',
  conflict: 'found two records that clash',
  proposal: 'suggests a roadmap change',
  insight: 'noticed something',
  move: 'needs you to act',
  task: 'needs you to do this',
  approval: 'asks for your approval',
  gate: 'changed it, and it waits for an admin',
  question: 'asks you',
  mention: 'mentioned you',
  orphan: 'shipped this, and nothing says whose turn it is',
  freed: 'is free to start: what it waited on is done',
  stopped: 'stopped before it finished',
  due: 'has work coming due',
  unasked: 'took this off your Inbox',
  review: 'finished',
};

export const PLACEHOLDER: Record<StageView['form'], string> = {
  record: 'Why you decline it, or a note for the history',
  batch: 'A note for the history of each record you accept',
  conflict: 'Why they do not clash, or what is wrong with the pick',
  question: 'Your answer; Enter in the bar sends it',
  proposal: 'What to change before it comes back',
  insight: 'Why it is fine (for example: reopened by mistake)',
  move: 'A note for the history, or why you send it back',
  approval: 'Why, when the act asks',
  gate: '',
  mention: 'Your reply',
  check: 'A note for the history',
  review: 'A note for the history',
};

/**
 * The words on the note box: an answer, why it is fine, why (needed) when
 * the first act cannot go without words, or a note. `asks` is whether the
 * label itself asks for words, so an act that needs them says no more.
 */
export function noteLabel(s: StageView): { readonly label: string; readonly placeholder: string; readonly asks: boolean } | null {
  if (!s.acts.some((a) => a.note)) return null;
  const first = s.acts[0];
  const why = (s.form === 'move' || s.form === 'check') && Boolean(first?.needsNote);
  const label = s.form === 'question' || s.form === 'mention' ? 'Your answer' : s.form === 'insight' ? 'Why it is fine' : why ? 'Why? (needed)' : 'A note';
  // A step finished with Done takes a note if the reader likes one, never an answer (VAN-3139).
  const placeholder = why ? 'Say why' : s.row.form === 'task' ? 'How it went, if you like' : PLACEHOLDER[s.form];
  return { label, placeholder, asks: label !== 'A note' };
}

/** What Open says: Open alone for a thing with no key of its own to name. */
export function openWord(r: DeskRow): string {
  return r.form === 'record' || r.form === 'batch' || r.form === 'conflict' || r.form === 'approval' || r.form === 'gate' || r.form === 'mention' || r.form === 'insight' ? 'Open' : `Open ${r.key}`;
}

/** Sets a dotted path in a body, copying each object on the way so the act's own body never changes. */
export function setPath(o: Record<string, unknown>, path: string, v: unknown): Record<string, unknown> {
  const [head, ...rest] = path.split('.');
  if (!rest.length) return { ...o, [head!]: v };
  const inner = (o[head!] && typeof o[head!] === 'object' ? o[head!] : {}) as Record<string, unknown>;
  return { ...o, [head!]: setPath(inner, rest.join('.'), v) };
}

/** An act's body with the note and the ticked parts in it: `true` when every part is ticked. */
export function actBody(a: Act, note: string, ticked: readonly string[], all: number): Record<string, unknown> {
  let body: Record<string, unknown> = { ...a.body };
  if (a.note && note) body = setPath(body, a.note, note);
  if (a.ticks) body = setPath(body, a.ticks, ticked.length === all ? true : [...ticked]);
  return body;
}

/** The values a person gave for an act's needs, by the need each meets (VANR-392). */
export type NeedValues = Readonly<Record<string, string>>;

/** The inputs of an act the person has not filled, and what only the item's page gives. */
export function missingOf(a: Act, vals: NeedValues): { readonly inputs: readonly string[]; readonly elsewhere: readonly string[] } {
  const n = a.needs;
  if (!n) return { inputs: [], elsewhere: [] };
  return { inputs: n.inputs.filter((i) => !i.optional && !vals[i.need]?.trim()).map((i) => i.title), elsewhere: n.elsewhere.map((e) => e.words) };
}

/** Whether an act waits on what only the item's page gives: it is never a button then. */
export const waits = (a: Act): boolean => Boolean(a.needs?.elsewhere.length);

/**
 * What the card leads with (VANW-1492). Where the act it would lead with
 * waits on its page, the card leads with the step that meets the wait:
 * its headline names that step, and the act stays a line under it.
 */
export interface NextStep {
  readonly ask: string;
  /** The act whose wait the card leads with, and the first thing it waits on. */
  readonly first?: { readonly act: Act; readonly need: PageNeed };
}

export function nextStep(s: StageView): NextStep {
  const lead = s.acts.find((a) => a.primary) ?? s.acts[0];
  const need = lead?.needs?.elsewhere[0];
  if (!lead || !need) return { ask: s.ask };
  return { ask: `Before you ${lead.label.toLowerCase()}: ${need.fix.charAt(0).toLowerCase()}${need.fix.slice(1)}`, first: { act: lead, need } };
}

/** The lines a Done when field holds, one criterion each, without list marks. */
export const criteriaIn = (text: string): string[] => text.split('\n').map((l) => l.replace(/^\s*(?:[-*]|\d+[.)])\s+/, '').trim()).filter(Boolean);

/**
 * The work an act files before its move (VAN-3155): the put that makes it,
 * titled as the request, in the kind the person picked. The card sends it
 * first, then links what it made came-from the request with the move.
 */
export function workToFile(a: Act, title: string, vals: NeedValues, key: string): { readonly verb: 'put'; readonly key: string; readonly kind: string; readonly title: string } | undefined {
  const v = vals['work']?.trim();
  if (!a.needs?.inputs.some((i) => i.kind === 'work') || !v?.startsWith(NEW_WORK)) return undefined;
  return { verb: 'put', key: `${key}:file`, kind: v.slice(NEW_WORK.length), title };
}

/**
 * An act whose move needs values, as one request to the batch route: the
 * labels, owner, and scope in one change, each link, then the move with
 * its note. Each write carries its own key from the act's, so a press sent
 * twice lands once.
 */
export function needsBatch(a: Act, item: string, note: string, vals: NeedValues, key: string): { readonly actions: readonly Record<string, unknown>[] } {
  const inputs = a.needs?.inputs ?? [];
  // An item's own fields go with the move, which saves them and moves in one act; its Done when is an edit of its text.
  const labels: Record<string, string | null> = {};
  const fields: Record<string, unknown> = {};
  const put: Record<string, unknown> = {};
  const links: Record<string, unknown>[] = [];
  for (const i of inputs) {
    const v = vals[i.need]?.trim();
    if (v === i.value) continue;
    // A field its form shows, emptied by hand, is cleared; one never filled is left as it is.
    if (!v && !(i.optional && i.value !== undefined && vals[i.need] !== undefined)) continue;
    if (i.kind === 'label') labels[i.name] = v || null;
    else if (i.kind === 'owner' || i.kind === 'scope') fields[i.kind] = v || null;
    else if (!v) continue;
    else if (i.kind === 'criteria') {
      const body = criteriaIn(v).reduce(withCriterion, i.base);
      // The whole body it joins is the edit's anchor, so a body changed since the card was read is refused, never overwritten.
      if (i.base) put['edits'] = [{ old: i.base, new: body }];
      else put['body'] = body;
    }
    else if (i.kind === 'work') {
      // New work is filed first and links came-from the item itself (`workToFile`); work that exists is its proof.
      if (!v.startsWith(NEW_WORK)) links.push({ verb: 'link', key: `${key}:link:proof`, item, rel: 'proof', target: v });
    }
    else links.push({ verb: 'link', key: `${key}:link:${i.rel}`, item, rel: i.rel, target: v });
  }
  return {
    actions: [
      ...(Object.keys(put).length ? [{ verb: 'put', key: `${key}:put`, item, ...put }] : []),
      ...links,
      { verb: 'move', key: `${key}:move`, item, ...actBody(a, note, [], 0), ...fields, ...(Object.keys(labels).length ? { labels } : {}) },
    ],
  };
}

/** The yes to what the check of a plan that started by itself would change: with every row ticked it says no count. */
export const APPROVE_AND_START = 'Approve and start';

/** The label on an act that keeps ticked parts: Approve, Approve all 3 parts, Approve 2 of 3, with what the act's own label adds (as it reads now). */
export function tickLabel(on: number, all: number, label = 'Approve'): string {
  if (label === APPROVE_AND_START) return on === all ? label : `Approve ${on} of ${all} and start`;
  // A batch's acts count the records they rule: Accept all 18, Send 3 of 18.
  if (!label.startsWith('Approve')) return on === all ? (all === 1 ? label : `${label} all ${all}`) : `${label} ${on} of ${all}`;
  const rest = label.replace(/^Approve/, '');
  return `${on === all ? (all === 1 ? 'Approve' : `Approve all ${all} parts`) : `Approve ${on} of ${all}`}${rest}`;
}
