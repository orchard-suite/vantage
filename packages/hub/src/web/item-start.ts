/**
 * Whether an item can start, and what stops it, as its page answers at the
 * top (VAN-0024, VAN-5067): one line that says ready or not, then each
 * thing it cannot finish without, in the order to clear them, each in
 * plain words with its act beside it. A record that waits on the reader
 * carries its question card, and so does a question asked of the reader,
 * so both are answered in place; a gate opens its item; a hold or a start
 * day only waits. The hand-out comes last, as the start itself. path.ts
 * works out the steps, and only steps the item needs are there: work only
 * ahead of it in a line delays it and blocks nothing.
 */
import { minutesText } from '@vantage/layout';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem, type Found } from '../tracking/access.ts';
import { HIDDEN, looseName, pathFor } from '../tracking/path.ts';
import type { PathItem, PathLine, PersonStep } from '../tracking/path-plan.ts';
import { questionFor, type AskCard } from '../tracking/questions.ts';
import { questionOf } from '../desk/stage.ts';
import { askCard } from '../decisions/ask.ts';
import { present, recordUrl, requireDecision } from '../decisions/read.ts';
import { mayRule, waits } from '../decisions/rule.ts';
import { conflictOf } from '../standards/repo.ts';
import { escapeHtml } from './html.ts';
import { itemUrl } from './work-views.ts';

/** One thing the item cannot start or finish without. */
export interface StartStep {
  readonly id: string;
  /** What it is, as HTML with its links. */
  readonly html: string;
  /** Answered here: a record's question or an item's, when it is the reader's to answer. */
  readonly card?: AskCard;
  /** Done on its own page. */
  readonly open?: { readonly href: string; readonly label: string };
  /** Nothing to do but wait for it. */
  readonly wait?: true;
}

export interface StartView {
  /** "Not ready to start: 2 things first", "Ready to start", "Nothing stops it", with "No waiting decision touches it" when none does. */
  readonly head: string;
  readonly ready: boolean;
  readonly steps: readonly StartStep[];
  /** The line to hand out last, when the hand-out is on another page. */
  readonly handout?: { readonly html: string; readonly href?: string };
  /** The item's own line waits on its hand-out: the page's start act is the go. */
  readonly go: boolean;
  /** When it ends once it moves, in agent time. */
  readonly time: string;
}

/** The order to clear them in: decisions first, then approvals, then what only waits. */
const ORDER: Readonly<Record<PersonStep['kind'], number>> = { record: 0, question: 1, gate: 2, held: 3, day: 4, handout: 5 };

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Whether the item can start and what stops it, or none for an item that is done. */
export async function startView(ctx: AppContext, p: Principal, f: Found): Promise<StartView | undefined> {
  const { path, items } = await pathFor(ctx, p, f);
  if (path.done) return undefined;
  const link = (id: string): string => {
    const it = items.get(id);
    return it?.visible ? `<a href="${escapeHtml(itemUrl(it.workspace, it.key))}">${escapeHtml(it.title)}</a>` : escapeHtml(HIDDEN);
  };
  const person = [...path.person].sort((a, b) => ORDER[a.kind] - ORDER[b.kind]);
  const steps: StartStep[] = [];
  for (const s of person) {
    if (s.kind === 'handout') continue;
    steps.push(await stepOf(ctx, p, s, items, link, f));
  }
  const out = person.find((s): s is Extract<PersonStep, { kind: 'handout' }> => s.kind === 'handout');
  const own = !!out && out.line.top?.key === f.item.key;
  const started = f.item.class === 'in-progress';
  // Whether a waiting decision touches the work is said every time, so a reader never wonders (VAN-0025).
  const touched = person.some((s) => s.kind === 'record' && s.held);
  const state = steps.length ? `${started ? 'Waits on' : 'Not ready to start:'} ${plural(steps.length, 'thing')} first` : out ? 'Ready to start' : 'Nothing stops it';
  const head = touched ? state : `${state}. No waiting decision touches it`;
  return {
    head,
    ready: !steps.length,
    steps,
    ...(out && !own ? { handout: handoutOf(out.line) } : {}),
    go: own,
    time: `Done ${minutesText(path.likely)} to ${minutesText(path.late)} of agent time after it moves; ${minutesText(path.work)} of work in all.`,
  };
}

function handoutOf(l: PathLine): NonNullable<StartView['handout']> {
  if (!l.top) return { html: `Then ${escapeHtml(looseName(l))} is handed out: only its owner starts it.` };
  const href = itemUrl(l.top.workspace, l.top.key);
  return { html: `Then <a href="${escapeHtml(href)}">${escapeHtml(l.top.title)}</a> is handed out: only its owner starts it.`, href };
}

async function stepOf(ctx: AppContext, p: Principal, s: Exclude<PersonStep, { kind: 'handout' }>, items: ReadonlyMap<string, PathItem>, link: (id: string) => string, f: Found): Promise<StartStep> {
  const at = (id: string): PathItem | undefined => (items.get(id)?.visible ? items.get(id) : undefined);
  switch (s.kind) {
    case 'record': {
      const own = s.for === f.item.id;
      // A decision that holds work on its ground says what it would change (VAN-0025).
      const why = s.held ? `It would change what ${own ? 'this work' : link(s.for)} is built on, so ${own ? 'this work' : 'it'} waits for the ruling.` : own ? 'This work waits on it.' : `${link(s.for)} waits on it.`;
      return CLASH.test(s.name) ? clashStep(ctx, p, Number(CLASH.exec(s.name)![1]), why) : recordStep(ctx, p, s.name, why);
    }
    case 'question': {
      // The item's own question leads its page already (VAN-3147).
      if (s.id === f.item.id) return { id: `q:${s.id}`, html: 'Answer its question, at the top of this page.', wait: true };
      const it = at(s.id);
      const mine = it ? await questionCard(ctx, p, it) : undefined;
      return { id: `q:${s.id}`, html: mine ? `Answer the question on ${link(s.id)}.` : `${link(s.id)} waits on an answer to its question.`, ...(mine ? { card: mine } : it ? { open: { href: itemUrl(it.workspace, it.key), label: 'Open it' } } : { wait: true as const }) };
    }
    case 'gate': {
      if (s.id === f.item.id) return { id: `g:${s.id}`, html: 'Approve it: it waits at a step only a person passes. Its moves are in the card above.', wait: true };
      const it = at(s.id);
      return { id: `g:${s.id}`, html: `Approve ${link(s.id)}: it waits at a step only a person passes.`, ...(it ? { open: { href: itemUrl(it.workspace, it.key), label: 'Open it to approve' } } : { wait: true as const }) };
    }
    case 'held':
      return { id: `h:${s.id}`, html: `${escapeHtml(s.by)} is on ${link(s.id)}. It moves when they let it go.`, wait: true };
    case 'day':
      return { id: `d:${s.id}`, html: `${link(s.id)} starts on ${escapeHtml(s.day)}.`, wait: true };
  }
}

/** A clash between records, by the address the wait names. */
const CLASH = /^conflicts\/(\d+)$/;

/** A clash the item waits on: settled on its own page, where its records sit side by side (VAN-3072). */
async function clashStep(ctx: AppContext, p: Principal, n: number, why: string): Promise<StartStep> {
  const c = await conflictOf(ctx.dbRead, p.orgId, n);
  const href = `/conflicts/${n}`;
  const what = c ? escapeHtml(firstSentence(c.why)) : `Clash ${n}`;
  return { id: `c:${n}`, html: `Rule the clash: <a href="${escapeHtml(href)}">${what}</a> ${why}`, open: { href, label: 'Rule it' } };
}

const firstSentence = (text: string): string => /^(.+?[.!?])(\s|$)/.exec(text.trim())?.[1] ?? text.trim();

/** A record the item waits on: its question to answer here when it waits on the reader, else where to read it. */
async function recordStep(ctx: AppContext, p: Principal, ref: string, why: string): Promise<StartStep> {
  const found = await requireDecision(ctx, p, ref, 'viewer').catch(() => undefined);
  if (!found) return { id: `r:${ref}`, html: `Decide ${escapeHtml(ref)}. ${why}`, wait: true };
  const [d] = await present(ctx, p, [found.row]);
  const href = recordUrl(d!.workspace, d!.ref);
  const title = `<a href="${escapeHtml(href)}">${escapeHtml(d!.title)}</a>`;
  const rules = waits(found.row) && (await mayRule(ctx.dbRead, p, found.row));
  if (!rules) return { id: `r:${ref}`, html: `${title} waits on ${escapeHtml(d!.waitsOn?.rulers.join(', ') || 'its decider')} to decide. ${why}`, open: { href, label: 'Read it' } };
  if (d!.ask && d!.status === 'proposed') return { id: `r:${ref}`, html: `Decide ${title}. ${why}`, card: askCard({ ref: d!.ref, ask: d!.ask }) };
  return { id: `r:${ref}`, html: `Decide ${title}. ${why}`, open: { href, label: 'Decide it' } };
}

/** An item's open question as its card, when the reader is the one it asks. */
async function questionCard(ctx: AppContext, p: Principal, it: PathItem): Promise<AskCard | undefined> {
  const part = await findItem(ctx, p, it.key).catch(() => undefined);
  if (!part || !questionFor(part.item, p)) return undefined;
  const q = await questionOf(ctx, p, part);
  return { ...q.card, id: q.card.id || null, api: `/api/v1/items/${encodeURIComponent(it.key)}/answer` };
}
