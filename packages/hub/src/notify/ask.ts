/**
 * A question as its notice carries it (ORC-0069 point 9, ORC-0015): what
 * Dispatch draws, and the calls its buttons make. A button answers as the
 * person who presses it, through the same door the card uses, so the hub
 * holds one answer whichever they press. A question whose answer takes more
 * than one press (values, several picks, a secret, an approval, whose
 * decline says why) has no buttons, and is
 * answered on its card.
 */
import type { ItemState, Question } from '../tracking/state.ts';
import { cardOf } from '../tracking/questions.ts';
import { STEP_NOT_NEEDED } from '../tracking/question-shape.ts';
import type { Ask } from '../sprout/contract.ts';

/** One button: the call it makes on this hub, and what the card says after. */
export interface NoticeAct {
  readonly title: string;
  readonly path: string;
  readonly body: Readonly<Record<string, unknown>>;
  readonly done: string;
}

export interface NoticeAsk {
  /** The question's id, which its card on the page is anchored by. */
  readonly id: string;
  /** What the question is on, over its headline: the item's key and title. */
  readonly on: { readonly key: string; readonly title: string };
  readonly lines: readonly string[];
  readonly choices: readonly { readonly label: string; readonly line: string; readonly pick?: boolean; readonly because?: string }[];
  readonly acts: readonly NoticeAct[];
}

/** What Dispatch takes: its limits count bytes. */
const MAX_ACTS = 5;
const TITLE_BYTES = 40;
const BODY_BYTES = 2_048;
const LINE_BYTES = 900;
const MAX_LINES = 20;

const bytes = (s: string): number => Buffer.byteLength(s);

function cut(s: string, max: number): string {
  if (bytes(s) <= max) return s;
  let out = s;
  while (bytes(out) > max - 3) out = [...out].slice(0, -1).join('');
  return `${out.trimEnd()}...`;
}

/** Words without the marks of Markdown a card would show as they are. */
const bare = (s: string): string => s.replace(/\*\*(.+?)\*\*/g, '$1').replace(/`([^`]+)`/g, '$1').trim();

const linesOf = (text: string): string[] => text.split('\n').map(bare).filter(Boolean).slice(0, MAX_LINES).map((l) => cut(l, LINE_BYTES));

/** The buttons, or none when they are too many, or one says more than a call may carry: a notice never offers only some of the choices. */
function acts(labels: readonly string[], path: string, body: (label: string) => Record<string, unknown>): NoticeAct[] {
  const out = labels.map((label) => ({ title: cut(label, TITLE_BYTES), path, body: body(label), done: bytes(label) <= 24 ? `answered "${label}" to` : 'answered' }));
  return out.length > MAX_ACTS || out.some((a) => bytes(JSON.stringify(a.body)) > BODY_BYTES) || new Set(out.map((a) => a.title)).size < out.length ? [] : out;
}

/** An item's question. */
export function itemAsk(item: Pick<ItemState, 'key' | 'title'>, q: Omit<Question, 'at'>): NoticeAsk {
  const card = cardOf(q);
  // An approver's no needs their reason, and a notice never offers only some of the choices.
  const onePress = !card.multi && !q.approval && !q.fields?.length && q.needs !== 'secret';
  const labels = [...card.choices.map((c) => c.label), ...(q.step ? [STEP_NOT_NEEDED] : [])];
  const starts = q.start ? [`Start makes and starts this work: ${q.start.title}`, ...q.start.done.map((d) => `Done when: ${d}`)] : [];
  return {
    id: q.id,
    on: { key: item.key, title: item.title },
    lines: [...linesOf(q.text), ...starts.map((l) => cut(bare(l), LINE_BYTES))].slice(0, MAX_LINES),
    choices: q.step ? [] : card.choices.filter((c) => c.line || c.pick).map((c) => ({ label: c.label, line: bare(c.line), ...(c.pick ? { pick: true } : {}), ...(c.because ? { because: bare(c.because) } : {}) })),
    acts: onePress ? acts(labels, `/api/v1/items/${encodeURIComponent(item.key)}/answer`, (option) => ({ question: q.id, option })) : [],
  };
}

/** What a run stopped to ask in its own conversation: its questions, its plan, or a secret. */
export function runAsk(item: Pick<ItemState, 'key' | 'title'>, conversation: string, id: string, ask: Ask): NoticeAsk {
  const on = { key: item.key, title: item.title };
  if (ask.kind === 'plan') return { id, on, lines: linesOf(ask.plan), choices: [], acts: [] };
  if (ask.kind === 'secret') return { id, on, lines: linesOf(`${ask.label}\n${ask.reason}`), choices: [], acts: [] };
  const one = ask.questions.length === 1 ? ask.questions[0]! : undefined;
  const send = `/api/sprout/conversations/${encodeURIComponent(conversation)}/send`;
  return {
    id,
    on,
    lines: ask.questions.flatMap((q) => linesOf(q.question)).slice(0, MAX_LINES),
    choices: (one?.options ?? []).map((o) => ({ label: o.label, line: bare(o.description) })),
    acts: one && !one.multiSelect ? acts(one.options.map((o) => o.label), send, (label) => ({ type: 'answer', ask: id, answer: { answers: { [one.question]: label } } })) : [],
  };
}

/** The part of the page a question is drawn at. */
export const askAnchor = (id: string): string => `ask-${id}`;

/** The brief Dispatch draws for each medium (ORC-0015), and the calls its buttons make. */
export function asEvent(title: string, a: NoticeAsk, said: (text: string) => string): Record<string, unknown> {
  const choices = a.choices.map((c) => cut(said(`${c.label}${c.line ? `: ${c.line}` : ''}${c.pick ? ` (Recommended${c.because ? `: ${c.because}` : ''})` : ''}`), LINE_BYTES));
  const brief = {
    over: [{ text: a.on.key, tone: 'thing' }, { text: cut(said(a.on.title), 200) }],
    headline: cut(said(title), 300),
    blocks: [...(a.lines.length ? [{ kind: 'prose', lines: a.lines.map(said) }] : []), ...(choices.length ? [{ kind: 'prose', title: 'Your choices', lines: choices }] : [])],
  };
  return { brief, ...(a.acts.length ? { actions: a.acts } : {}) };
}
