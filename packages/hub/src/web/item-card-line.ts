/**
 * The one line an item's card says where little is in its way (VAN-5084):
 * ready, blocked, in a plan nobody started, or in line. The page draws it
 * beside a dot in the state's color, with its buttons under it, or on one
 * row with them where they fit. What else a person should know before
 * they press stands under it in a line each. A start on blocked work brings
 * in everything in its way, in order, so the buttons here say how many.
 */
import { startingWords, type Starting } from '@vantage/layout';
import type { StartAhead } from '../tracking/start.ts';
import { escapeHtml } from './html.ts';
import type { CardBtn, PillLook, Tone } from './item-acts.ts';
import { chainLabel, WORDS } from './item-card-words.ts';
import type { StartStep } from './item-start.ts';

/** Where a slim card stands, in one line: its words, a count that opens the rows it counts, and what stands under it. */
export interface CardLine {
  readonly dot: PillLook;
  readonly html: string;
  /** How many more there are, in words: a press lists each as a row. */
  readonly count?: string;
  /** What follows the count. */
  readonly end?: string;
  /** What to know before a press, as HTML, a line each. */
  readonly under: readonly string[];
}

const link = (href: string | undefined, text: string): string => (href ? `<a href="${escapeHtml(href)}">${escapeHtml(text)}</a>` : escapeHtml(text));
const others = (n: number): string => `${n} ${n === 1 ? 'other' : 'others'}`;

/** What stands beside a start, as lines: another part a builder is on, or a plan that holds more than fits. What it waits on is the card's own line. */
export const knowLines = (a: StartAhead | undefined): string[] =>
  (a?.warnings ?? []).flatMap((w) => (w.id === 'waits' ? [] : [`${w.id === 'parent' ? 'A builder is on ' : ''}${link(w.about.href, w.about.title ?? w.about.key)}. ${escapeHtml((w.says ?? '').replace(/^A builder is on it now\.\s*/, ''))}`.trim()]));

/** What the card says of work that landed though nobody started it. */
export const LANDED = 'Its work has landed. An agent can check if it is done.';

/** Work that can start now. `lines` counts its Done when, for work that landed already. */
export function readyLine(a: StartAhead | undefined, says: string, behind: readonly string[], lines?: { readonly met: number; readonly of: number }): CardLine {
  const proven = lines?.of ? ` ${lines.met} of ${lines.of} ${lines.of === 1 ? 'line is' : 'lines are'} proven.` : '';
  const html = a?.landed ? LANDED : a?.ask ? `Ready to start, with a yes from ${escapeHtml(a.ask.who)}` : 'Ready to start';
  return { dot: 'ready', html, under: [...[a?.landed ? `${a.landed}.${proven}` : '', a?.queue?.why ?? '', ...(a?.landed ? [] : [says, ...behind])].filter(Boolean).map(escapeHtml), ...knowLines(a)] };
}

/** Work that something is in the way of: the root by name, then how many more. */
export function waitsLine(steps: readonly StartStep[], under: readonly string[]): CardLine {
  const [root] = steps;
  const more = steps.length - 1;
  const built = root!.dot === 'work';
  // A row that is only a thing's name needs the words; any other says its own.
  const bare = root!.id.startsWith('w:') || /^<a [^>]*>[^<]*<\/a>$/.test(root!.html);
  return {
    dot: built ? 'work' : 'blocked',
    html: `${bare ? 'Waits on ' : ''}${root!.html.replace(/\.$/, '')}${built ? ', being built now' : ''}`,
    ...(more ? { count: `${built ? ', ' : ' '}and ${more} more` } : {}),
    under,
  };
}

/** Work that is started, and goes on by itself when what holds it lets go. */
export function inLineLine(steps: readonly StartStep[], a: StartAhead | undefined, turn: boolean): CardLine {
  const line = { dot: 'work', under: [] } as const;
  const limit = a?.queue?.limit;
  if (turn || !steps.length) return { ...line, html: `Starts by itself when ${!turn && limit ? (limit === 'spend' ? 'spend allows' : 'a builder is free') : 'its turn comes'}` };
  if (steps.length === 1) return { ...line, html: `Starts by itself when ${steps[0]!.html} is done` };
  return { ...line, html: 'Starts by itself when ', count: others(steps.length), end: ' are done' };
}

/** A start its reader's press set going, before a builder has it: on its way, waiting for its machine, or failed, with why. None where another card says it: a start in line behind a limit, or one that waits for a yes. */
export function startingLine(s: Starting): CardLine | undefined {
  if (s.step === 'opening') return { dot: 'work', html: s.again ? 'Restarting' : 'Starting', under: [...(s.again ? [escapeHtml(`${s.again.replace(/[.\s]+$/, '')}.`)] : []), 'A builder is on its way. You can move on.'] };
  if (s.step === 'asleep' || s.step === 'failed') return { dot: s.step === 'failed' ? 'stop' : 'work', html: escapeHtml(startingWords(s)), under: [] };
  return undefined;
}

/** What a start on blocked work reads of its page. */
export interface BlockedStart {
  readonly key: string;
  readonly steps: readonly StartStep[];
  readonly ahead: StartAhead | undefined;
  /** The reader's press starts it, or asks for its start. */
  readonly press: boolean;
  /** Its own start stands already. */
  readonly standing: boolean;
}

/** The buttons of blocked work: the ones on its bar, and the rest for its menu. */
export function blockedBtns(b: BlockedStart): { readonly bar: readonly CardBtn[]; readonly more: readonly CardBtn[] } {
  const root = b.steps[0]!;
  const goals = b.ahead?.chain;
  // What clears the way with the reader's own hands leads: an answer, a ruling, an approval.
  const own: CardBtn[] = root.yours && root.open && !root.start ? [{ kind: 'link', href: root.open.href, label: root.open.label, tone: 'primary' }] : [];
  const lead: Tone = own.length ? 'plain' : 'primary';
  const first: CardBtn[] = root.start ? [{ kind: 'first', ...root.start, label: `${root.start.asks ? 'Ask to start' : 'Start'} only ${root.start.key}`, tone: 'plain' }] : [];
  const past = b.ahead?.warnings.some((w) => w.id === 'waits');
  // Past what nobody works is a start anyway; past work a builder is on is a start now.
  const anyway: CardBtn = { kind: 'start', label: WORDS.anyway, tone: 'ghost', waits: true, bare: true, ...(past || !b.ahead ? {} : { now: true as const }) };
  const alone = first.map((x) => ({ ...x, label: `${root.start!.asks ? 'Ask to start' : 'Start'} ${root.start!.key}`, tone: lead }) as CardBtn);
  if (!b.press) return first.length && !b.standing ? { bar: [...own, ...alone], more: [] } : { bar: own, more: first };
  if (b.ahead?.ask) return { bar: [...own, { kind: 'start', label: 'Ask to start', tone: 'plain', waits: true }], more: first };
  const go: CardBtn[] = goals ? [{ kind: 'chain', goals, label: chainLabel(goals.length, goals.includes(b.key)), tone: lead }] : b.standing ? [] : [{ kind: 'later', label: `Start after ${b.steps.length === 1 ? 'it' : 'them'}`, tone: lead }];
  // Its own start stands, so the start still owed is of what holds it.
  if (b.standing) return { bar: [...own, ...(goals ? go : alone)], more: [...(goals ? first : []), { ...anyway, label: WORDS.ahead, now: true } as CardBtn] };
  return own.length ? { bar: [...own, ...go], more: [anyway, ...first] } : { bar: [...go, anyway], more: first };
}
