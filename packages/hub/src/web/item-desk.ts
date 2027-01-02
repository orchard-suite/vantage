/**
 * What an open request's card says to the desk that works it (VAN-3155):
 * who to answer, whether the reader may take it, and the question that
 * waits on its asker. A desk reads, replies, asks, and takes; giving a
 * request to an agent is one more choice, so a start is in the card's menu
 * and never on its bar. A question the team asked its asker is theirs to
 * answer, so the team reads that it waits, and never that it needs them.
 */
import { whenText } from '../day.ts';
import { isSolvedAsk } from '../tracking/hub-questions.ts';
import { asks } from '../tracking/questions.ts';
import { people } from '../tracking/read.ts';
import { askingSide } from '../tracking/still-asked.ts';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import type { Found } from '../tracking/access.ts';
import type { Question } from '../tracking/state.ts';
import type { CardBtn, CardRow, ItemFacts, Tone } from './item-acts.ts';
import { escapeHtml } from './html.ts';

/** An open question the asker owes an answer to. */
export interface DeskAsked {
  readonly id: string;
  readonly text: string;
  /** Who asked it, by name; none for an agent or the hub with no person behind it. */
  readonly by?: string;
  readonly at: string;
  /** The reader asked it, so they may take it back. */
  readonly mine?: true;
}

export interface DeskFacts {
  /** Whoever asked, by name, when that is someone else: the one a reply and a question go to. */
  readonly who?: string;
  /** The reader may make it theirs, and it is not yet. */
  readonly take?: true;
  /** What waits on the asker, newest first. */
  readonly asked?: readonly DeskAsked[];
  /** A promised time to answer or resolve stands still while a question waits. */
  readonly clock?: true;
}

/** The open questions that ask the request's asker and not this reader: the team waits on them, and owes them nothing. */
export const waitsOnAsker = (s: Pick<Found['item'], 'questions' | 'askerId'>, p: Pick<Principal, 'userId' | 'teamIds'>): readonly Question[] =>
  s.askerId === null || s.askerId === p.userId ? [] : [...s.questions].reverse().filter((q) => !q.gate && !q.approval && !isSolvedAsk(q) && !asks(q, p) && q.to.some((o) => o.kind === 'user' && o.id === s.askerId));

/** An open request as its reader's desk meets it. */
export async function deskOf(ctx: AppContext, p: Principal, f: Found, o: { readonly edits: boolean; readonly clock: boolean }): Promise<DeskFacts> {
  const { item } = f;
  const asked = waitsOnAsker(item, p);
  const names = await people(ctx, [...new Set([item.askerId, ...asked.map((q) => q.by)].filter((x): x is string => !!x))]);
  const who = item.askerId && item.askerId !== p.userId ? names.get(item.askerId) : undefined;
  const mine = item.owner?.kind === 'user' && item.owner.id === p.userId;
  return {
    ...(o.edits && who ? { who } : {}),
    ...(o.edits && !mine ? { take: true as const } : {}),
    ...(asked.length ? { asked: asked.map((q) => ({ id: q.id, text: q.text, ...(q.by && names.get(q.by) ? { by: q.by === p.userId ? 'You' : names.get(q.by)! } : {}), at: q.at, ...(o.edits && askingSide(q, item, p) ? { mine: true as const } : {}) })) } : {}),
    ...(o.clock ? { clock: true as const } : {}),
  };
}

type Btn = CardBtn | undefined | false;
/** What the fold in item-acts.ts takes from here; its own draft has more. */
interface DeskDraft {
  readonly at: string;
  readonly pill: readonly [string, 'plain'];
  readonly say: string;
  readonly say2?: string;
  readonly rows?: readonly CardRow[];
  readonly bar: readonly Btn[];
  readonly ends: 'none';
}

/** What a desk does with any open request: write to whoever asked, and take it. */
const deskBtns = (d: DeskFacts, lead: Tone): readonly CardBtn[] => [
  ...(d.who ? [{ kind: 'write' as const, label: 'Reply or ask', tone: lead }] : []),
  ...(d.take ? [{ kind: 'take' as const, label: 'Take it', tone: d.who ? ('plain' as const) : lead }] : []),
];

/** A question waits on the asker: what was asked, by whom, and since when. */
export function askedCard(d: DeskFacts, who: string): DeskDraft | undefined {
  const [first] = d.asked ?? [];
  if (!first) return undefined;
  const own = d.asked!.find((q) => q.mine);
  return {
    at: 'asker',
    pill: ['Waiting', 'plain'],
    say: `It waits on ${who} to answer.`,
    // Whoever asked is told of the answer; the rest of the team reads it here.
    say2: [d.clock ? 'The time you promised stands still until then.' : '', own ? 'You hear when the answer is in.' : ''].filter(Boolean).join(' '),
    rows: d.asked!.map((q) => ({ id: `q:${q.id}`, dot: 'wait', html: escapeHtml(q.text), says: `${q.by ?? 'An agent'} asked ${whenText(q.at)}.` })),
    bar: [...(d.take ? deskBtns({ take: true }, 'plain') : []), ...(d.who ? deskBtns({ who: d.who }, 'plain') : []), own && { kind: 'unask', question: own.id, label: 'Take the question back', tone: 'ghost' }],
    ends: 'none',
  };
}

/** A request nothing else has a say in: who asked and who has it, then what a desk does next. */
export function deskCard(m: ItemFacts, d: DeskFacts, acts: readonly Btn[]): DeskDraft {
  const own = m.owner !== null && m.owner === m.me;
  const from = d.who ?? (m.asker ? (m.asker === m.me ? 'You' : m.asker) : undefined);
  const say = from ? `${from} asked for this${/^(today|yesterday)$/.test(m.filed) ? ` ${m.filed}` : ` on ${m.filed}`}.` : `Asked ${m.filed}.`;
  const has = own ? 'You have it.' : m.owner ? `${m.owner} has it.` : 'Nobody has it yet.';
  // Its own asker has nobody to write to and nothing to take, so the next step leads.
  const leads = deskBtns(d, 'primary');
  if (!m.author) return { at: 'desk', pill: [m.state.text, 'plain'], say, say2: has, bar: [{ kind: 'watch' }], ends: 'none' };
  return { at: 'desk', pill: [m.state.text, 'plain'], say, say2: has, bar: leads.length ? [...leads, ...acts] : acts.map((b, i) => (i === 0 && b && 'tone' in b ? { ...b, tone: 'primary' as const } : b)), ends: 'none' };
}

const STARTS = new Set<CardBtn['kind']>(['start', 'chain', 'later', 'first', 'after', 'resume', 'elsewhere']);

/** A card of a request: every start it would put on its bar is in the menu, and what a desk does takes its place. */
export function deskFirst<T extends { readonly at: string; readonly bar: readonly Btn[]; readonly more?: readonly (CardBtn | undefined)[] }>(t: T, d: DeskFacts): T {
  const bar = t.bar.filter((b): b is CardBtn => !!b);
  const starts = bar.filter((b) => STARTS.has(b.kind));
  const rest = bar.filter((b) => !STARTS.has(b.kind));
  // Whether to take it on is asked with its own buttons first, and the answer may still need a word with whoever asked.
  const asks = t.at === 'request' || t.at === 'approval';
  const has = rest.some((b) => b.kind === 'write' || b.kind === 'take');
  const adds = has || !(asks || starts.length) ? [] : deskBtns(d, !asks && !rest.some((b) => 'tone' in b && b.tone === 'primary') ? 'primary' : 'plain');
  return { ...t, bar: asks ? [...rest, ...adds] : [...adds, ...rest], more: [...starts.filter((b) => b.kind !== 'elsewhere' && b.kind !== 'after'), ...(t.more ?? [])] };
}
