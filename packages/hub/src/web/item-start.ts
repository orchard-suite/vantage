/**
 * Whether an item can start, and what stops it, as its page's one card
 * answers (VAN-0024, VAN-5017): one line that says ready or not, then each
 * thing it cannot finish without, in the order to clear them, each in
 * plain words with its act beside it. A record that waits on the reader
 * carries its question card, and so does a question asked of the reader,
 * so both are answered in place; another item's approval opens that item,
 * and the item's own is its card's ask, never a step before itself; a hold
 * or a start day only waits. The hand-out comes last, as the start itself. path.ts
 * works out the steps, and only steps the item needs are there: work only
 * ahead of it in a line delays it and blocks nothing.
 */
import { minutesText } from '@vantage/layout';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { findItem, type Found } from '../tracking/access.ts';
import { isOwner } from '../tracking/owner.ts';
import { itemTurn } from '../tracking/item-turn.ts';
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
  /** The step is the reader's own to take: their answer, their ruling, their approval, or their start. */
  readonly yours?: true;
}

export interface StartView {
  /** "Not ready to start: 2 things first", "Not approved yet", "Ready to start", or "Nothing stops it". */
  readonly head: string;
  /** No waiting decision touches the work: said every time, so a reader never wonders (VAN-0025). */
  readonly untouched: boolean;
  readonly ready: boolean;
  /** The item stands at its own approval: its card asks for it, and its start waits for it. */
  readonly step?: true;
  readonly steps: readonly StartStep[];
  /** The line to hand out last, when the hand-out is on another page. */
  readonly handout?: { readonly html: string; readonly href?: string };
  /** The item's own line waits on its hand-out: the page's start act is the go. */
  readonly go: boolean;
  /** How long it takes once it moves, in agent time: "45 m to 1 h 30 m". */
  readonly span: string;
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
  // The item's own approval is its card's ask, never a step before itself.
  const atStep = person.some((s) => s.kind === 'gate' && s.id === f.item.id);
  for (const s of person) {
    if (s.kind === 'handout' || (s.kind === 'gate' && s.id === f.item.id)) continue;
    steps.push(await stepOf(ctx, p, s, items, link, f));
  }
  // Work it waits on that no step above speaks for: nothing starts by itself, so it is said, with who moves it.
  const said = new Set(person.flatMap((s) => ('id' in s ? [s.id] : [])));
  for (const lane of path.lanes) {
    for (const x of lane.steps) {
      const it = items.get(x.id);
      if (x.why !== 'wait' || !x.need || !it || said.has(x.id)) continue;
      if (it.started) steps.push({ id: `w:${x.id}`, html: `${link(x.id)} is under way. This work starts when it is done.`, wait: true });
      else if (lane.line?.running) steps.push({ id: `w:${x.id}`, html: `${link(x.id)} runs first, in its line. This work starts when it is done.`, wait: true });
      else if (!lane.line) {
        // Work nobody has started is its owner's to start (ORC-4026).
        const mine = isOwner(it.owner ?? null, p);
        const href = it.visible ? itemUrl(it.workspace, it.key) : undefined;
        steps.push({ id: `w:${x.id}`, html: mine ? `Start ${link(x.id)}: this work waits on it, and nobody has started it.` : `${link(x.id)} has not started. This work waits on it.`, ...(href ? { open: { href, label: mine ? 'Open it to start' : 'Open it' } } : { wait: true as const }), ...(mine ? YOURS : {}) });
      }
    }
  }
  const out = person.find((s): s is Extract<PersonStep, { kind: 'handout' }> => s.kind === 'handout');
  const own = !!out && out.line.top?.key === f.item.key;
  const started = f.item.class === 'in-progress';
  const touched = person.some((s) => s.kind === 'record' && s.held);
  const state = steps.length ? `${started ? 'Waits on' : 'Not ready to start:'} ${plural(steps.length, 'thing')} first` : atStep ? 'Not approved yet' : out ? 'Ready to start' : 'Nothing stops it';
  return {
    head: state,
    untouched: !touched,
    ready: !steps.length && !atStep,
    steps,
    ...(atStep ? { step: true as const } : {}),
    ...(out && !own ? { handout: handoutOf(out.line) } : {}),
    go: own,
    span: `${minutesText(path.likely)} to ${minutesText(path.late)}`,
  };
}

function handoutOf(l: PathLine): NonNullable<StartView['handout']> {
  if (!l.top) return { html: `Then ${escapeHtml(looseName(l))} is handed out: only its owner starts it.` };
  const href = itemUrl(l.top.workspace, l.top.key);
  return { html: `Then <a href="${escapeHtml(href)}">${escapeHtml(l.top.title)}</a> is handed out: only its owner starts it.`, href };
}

const YOURS = { yours: true as const };

/** Whose move a step's item is, by the one fold (ORC-4026): a person's, and whether it is the reader's own press, theirs or their idle agents'. */
async function moverOf(ctx: AppContext, p: Principal, it: PathItem | undefined): Promise<{ readonly person: boolean; readonly mine: boolean }> {
  const part = it?.visible ? await findItem(ctx, p, it.key).catch(() => undefined) : undefined;
  const turn = part ? (await itemTurn(ctx, part.item, part.kind.definition)).turn : undefined;
  const m = turn?.mover;
  return { person: turn?.whose === 'person' || turn?.whose === 'owner', mine: !!m && ((m.kind === 'person' && m.who === p.userId) || (m.kind === 'queue' && m.who === `agents:${p.userId}`)) };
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
      return { id: `q:${s.id}`, html: mine ? `Answer the question on ${link(s.id)}.` : `${link(s.id)} waits on an answer to its question.`, ...(mine ? { card: mine, ...YOURS } : it ? { open: { href: itemUrl(it.workspace, it.key), label: 'Open it' } } : { wait: true as const }) };
    }
    case 'gate': {
      const it = at(s.id);
      // Who approves is the one fold's answer (ORC-4026): a person's press, or agents nobody has started.
      const { person, mine } = await moverOf(ctx, p, it);
      return { id: `g:${s.id}`, html: person ? `Approve ${link(s.id)}: it waits on a person's approval.` : `${link(s.id)} is not approved yet.`, ...(it ? { open: { href: itemUrl(it.workspace, it.key), label: person ? 'Open it to approve' : 'Open it' } } : { wait: true as const }), ...(mine ? YOURS : {}) };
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
  if (d!.ask && d!.status === 'proposed') return { id: `r:${ref}`, html: `Decide ${title}. ${why}`, card: askCard({ ref: d!.ref, ask: d!.ask }), ...YOURS };
  return { id: `r:${ref}`, html: `Decide ${title}. ${why}`, open: { href, label: 'Decide it' }, ...YOURS };
}

/** An item's open question as its card, when the reader is the one it asks. */
async function questionCard(ctx: AppContext, p: Principal, it: PathItem): Promise<AskCard | undefined> {
  const part = await findItem(ctx, p, it.key).catch(() => undefined);
  if (!part || !questionFor(part.item, p)) return undefined;
  const q = await questionOf(ctx, p, part);
  return { ...q.card, id: q.card.id || null, api: `/api/v1/items/${encodeURIComponent(it.key)}/answer` };
}
