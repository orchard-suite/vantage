/**
 * What the hub woke this conversation with, as its person sees it (VAN-5041
 * point 15): one line for each thing that is new, where it happened, and
 * the full card of a question under its line. What the agent said and did
 * about it folds behind the last line. A question belongs to the first
 * place that asked it, so it is drawn once: its card while nothing was said
 * after it, the line that it was asked once the person talked past it, and
 * the line that it was answered. One on an item the person snoozed is a line
 * that says when it comes back, wherever it stood. A wake with nothing new is
 * one quiet line. What shipped starts no turn: its line stands alone, says
 * whether the change is live yet, and opens the item. The lines between two messages then share one (update-fold.ts).
 * A message from another of the person's chats is a row of its own in any conversation
 * (chat-message-row.tsx), and what this one says back follows it as any answer does; one
 * that reached a turn under way stands where it came, and the turn goes on around it.
 *
 * In any other conversation an answer keeps the cards of what it names
 * that waits on the person, under the newest answer that names it.
 */
import { backText } from '../../../../hub/src/day.ts';
import { isMove, moveId, type ShippedFacts } from '../../../../hub/src/sprout/asked-shape.ts';
import { SPROUT_PAGE, type AskedQuestion } from '../../../../hub/src/sprout/contract.ts';
import { isChatNews, type NewsLine } from '../../../../hub/src/tracking/wake-words.ts';
import type { Conversation, Turn } from '../state/conversation.ts';
import { pathOf, type AsksRow, type ReadRow } from './made.ts';
import type { TimelineRow, TimelineRowOf } from './rows.ts';
import { formatDuration } from './timestamp-format.ts';

/** The questions a conversation put before its person, and whether they are read since the last thing it asked. */
export interface Asked {
  readonly list: readonly AskedQuestion[];
  readonly current: boolean;
  /** Each item the conversation says shipped, by its key, as it stands now. */
  readonly shipped?: Readonly<Record<string, ShippedFacts>>;
}

export type UpdateTone = 'ok' | 'bad' | 'ask' | 'was' | 'later' | 'chat';

/** One thing that happened, in one line. */
export interface UpdateRow {
  readonly kind: 'update';
  readonly id: string;
  readonly at: string;
  readonly tone: UpdateTone;
  /** What happened, and to what: Shipped, and the item. */
  readonly word: string;
  readonly title: string;
  readonly says?: string;
  /** The page of the chat a message went to. */
  readonly href?: string;
  /** The page of the item that shipped, which a line with nothing behind it opens. */
  readonly page?: string;
  /** The question on this line that still waits on the person. */
  readonly waits?: string;
  /** The item the reader snoozed, which this line brings back. */
  readonly snoozed?: string;
  /** What a press of the line opens; none on a line with nothing behind it. */
  readonly opens?: string;
  readonly expanded?: boolean;
}

/** A wake that brought the person nothing new. */
export interface CheckedInRow {
  readonly kind: 'checked-in';
  readonly id: string;
  readonly at: string;
  readonly label: string;
  readonly opens: string;
  readonly expanded: boolean;
}

/** The end of what a line opens: when, how long the turn took, which shows its steps, and what it read. */
export interface UpdateFootRow {
  readonly kind: 'update-foot';
  readonly id: string;
  readonly at: string;
  readonly label: string;
  /** The turn whose steps the label shows and hides; none when it has no steps folded. */
  readonly steps?: string;
  readonly expanded: boolean;
  /** What the turn rests on. */
  readonly sources: ReadRow['sources'];
  /** The items its lines are about that it did not read. */
  readonly about: readonly { readonly key: string; readonly title: string; readonly href: string }[];
  readonly text?: string;
  readonly fork?: string;
}

/** A message from another of the person's chats. */
export interface ChatMessageRow {
  readonly kind: 'chat-message';
  readonly id: string;
  readonly at: string;
  /** The chat it came from, what it was called then, and its page. */
  readonly chat: string;
  readonly title: string;
  readonly href: string;
  readonly says: string;
  /** It began a turn; without it, it reached one under way. */
  readonly starts?: true;
}

export type NewsRow = UpdateRow | CheckedInRow | UpdateFootRow | ChatMessageRow;

/** Where the hub spoke in the conversation: a wake with its news, or a message with none, which only ends the wake before it. */
export interface HubMark {
  readonly kind: 'hub-mark';
  readonly id: string;
  readonly at: string;
  readonly news?: readonly NewsLine[];
  /** It started no turn, so the rows after it are not its own. */
  readonly aside?: true;
}

export type MarkedRow = TimelineRow | HubMark;

/** Whether the hub wakes this conversation with news: it is somebody's chief of staff. A message from another chat reaches any. */
export const isWoken = (conversation: Conversation | undefined): boolean => conversation?.entries.some((e) => (e.kind === 'message' || e.kind === 'news') && e.news !== undefined && !isChatNews(e.news)) ?? false;

/** How long, as a line says it: 3.4 s. */
const took = (ms: number): string => formatDuration(ms).replace(/^([\d.]+)(m?s)$/, '$1 $2');

/** What the agent answers when its line and its card already say it all. */
const NOTHING = /^nothing to add\.?$/i;

/** Where each question stands in the talk. */
export interface Standing {
  /** The rows of the questions first asked at an answer: a line for each the person talked past or answered, and the cards of the rest. */
  readonly under: (turn: string) => TimelineRow[];
  /** The questions that wait on the person after the talk moved on, oldest first. */
  readonly past: readonly AskedQuestion[];
  readonly lines: (mark: HubMark, turns: readonly Turn[]) => { readonly row: UpdateRow; readonly card?: AsksRow }[];
  /** The turns each wake started. */
  readonly turnsOf: (mark: HubMark) => readonly Turn[];
}

/** Whether a question asks its person now: it is open, and they did not snooze it. */
const asksNow = (q: AskedQuestion): boolean => q.state === 'open' && !q.snoozed;

const NONE: Asked = { list: [], current: true };

/** Reads where each question stands. `chief`: the hub wakes this conversation, so its questions keep their first place. `saying`: a message of the person's is on its way. */
export function standingOf(conversation: Conversation, asked: Asked | undefined, chief: boolean, saying: boolean): Standing {
  const { list, current, shipped }: Asked = asked ?? { ...NONE, current: false };
  /** What a line of an item that ended adds to it: whether its change is live, and its page. */
  const factsOf = (n: NewsLine): Pick<UpdateRow, 'says' | 'page'> => {
    const facts = n.what === 'shipped' ? shipped?.[n.key] : undefined;
    const says = [n.says?.replace(/\.$/, ''), facts?.live].filter(Boolean).join('. ');
    return { ...(facts?.live ? { says } : n.says ? { says: n.says } : {}), ...(facts ? { page: pathOf(facts.url) } : {}) };
  };
  const messages = conversation.entries.filter((e) => e.kind === 'message');
  const places = new Map<string, number>([...messages.map((e) => [e.id, e.seq] as const), ...conversation.turns.map((t) => [t.id, t.seq] as const)]);
  const spoke = messages.findLast((e) => !e.hub && !e.resumes)?.seq ?? 0;
  const isBehind = (place: string): boolean => saying || spoke > (places.get(place) ?? Infinity);
  // A run started here has its panel, which holds its item's question (run-panel.tsx): no other place in the talk draws that card, and the line over the message box says it waits.
  const panels = new Set(conversation.entries.flatMap((e) => (e.kind === 'offer' && e.settled?.href ? [decodeURIComponent(e.settled.href.split('/').at(-1) ?? '')] : [])));
  const inPanel = (q: AskedQuestion): boolean => panels.has(q.key);
  const isPast = (q: AskedQuestion): boolean => inPanel(q) || isBehind(q.places[0] ?? '');
  const wakes = new Map<string, readonly Turn[]>();
  messages.forEach((e, i) => {
    if (e.news) wakes.set(e.id, conversation.turns.filter((t) => t.seq > e.seq && t.seq < (messages[i + 1]?.seq ?? Infinity)));
  });
  // A turn another chat began stands in the talk as any turn does.
  const woken = new Set(messages.filter((e) => !isChatNews(e.news)).flatMap((e) => (wakes.get(e.id) ?? []).map((t) => t.id)));
  /** The place a question is drawn at: the first that asked it in a chief of staff's conversation, else the newest. */
  const homeOf = (q: AskedQuestion): string | undefined => (chief ? q.places[0] : q.places.at(-1));
  const card = (place: string, questions: readonly AskedQuestion[]): AsksRow => ({ kind: 'turn-asks', id: `turn-asks:${place}`, questions });

  const lineOf = (id: string, at: string, q: AskedQuestion): UpdateRow => {
    if (q.state === 'answered') return { kind: 'update', id, at: q.at ?? at, tone: 'was', word: q.mine ? 'You answered' : 'Answered', title: q.answer ?? '', says: q.text };
    if (q.state === 'gone') return { kind: 'update', id, at, tone: 'was', word: q.step ? 'Needed you' : 'Asked you', title: q.title, ...(isMove(q) ? {} : { says: q.text }) };
    if (q.snoozed) return { kind: 'update', id, at, tone: 'later', word: 'Snoozed', title: `until ${backText(q.snoozed)}`, says: isMove(q) ? q.title : q.text, snoozed: q.key };
    if (isMove(q)) return { kind: 'update', id, at, tone: 'ask', word: 'Needs you', title: q.title, says: q.text };
    if (isPast(q)) return { kind: 'update', id, at, tone: 'ask', word: q.step ? 'Needs you' : 'Asked you', title: q.title, says: q.text, waits: q.text };
    return { kind: 'update', id, at, tone: 'ask', word: q.step ? 'Needs you' : 'Asks you', title: q.title, waits: q.text };
  };
  const drawn = (id: string, at: string, q: AskedQuestion): { row: UpdateRow; card?: AsksRow } => ({ row: lineOf(id, at, q), ...(asksNow(q) && q.card && !isPast(q) ? { card: card(q.id, [q]) } : {}) });

  return {
    turnsOf: (mark) => wakes.get(mark.id) ?? [],
    past: list.filter((q) => asksNow(q) && q.card && (chief ? isPast(q) : inPanel(q))),
    under: (turn) => {
      if (woken.has(turn)) return [];
      const here = list.filter((q) => homeOf(q) === turn);
      const at = conversation.turns.find((t) => t.id === turn)?.ended?.at ?? '';
      // A chief of staff's question keeps its first place as a line; any other conversation keeps only what is open.
      const lines = here.filter((q) => (q.state === 'open' && q.snoozed) || (chief && (q.state === 'answered' || (q.state === 'open' && isPast(q))))).map((q) => lineOf(`update:${turn}:${q.id}`, at, q));
      const open = here.filter((q) => asksNow(q) && q.card && !(chief ? isPast(q) : inPanel(q)));
      return [...lines.map((row, i) => (i === lines.length - 1 && !open.length ? { ...row, last: true as const } : row)), ...(open.length ? [card(turn, open)] : [])];
    },
    lines: (mark, turns) => {
      const out: { row: UpdateRow; card?: AsksRow }[] = [];
      const shown = new Set<string>();
      for (const n of mark.news ?? []) {
        if (n.what === 'chat') continue;
        const id = `update:${mark.id}:${n.what}:${n.key}${n.question ? `:${n.question}` : ''}`;
        const q = n.question || n.what === 'asks' || n.what === 'needs' ? (list.find((x) => x.id === (n.question ?? moveId(mark.id, n.key))) ?? list.find((x) => x.key === n.key && x.places.includes(mark.id))) : undefined;
        if (n.what === 'shipped' || n.what === 'stopped') out.push({ row: { kind: 'update', id, at: mark.at, tone: n.what === 'shipped' ? 'ok' : 'bad', word: n.what === 'shipped' ? 'Shipped' : 'Stopped', title: n.title, ...factsOf(n) } });
        else if (!q) {
          // Until the questions are read the line stands without its card. One the person talked past, or one nowhere to be found, was asked, and that is all that is known.
          const lost = current || isBehind(mark.id);
          const asks = n.what === 'asks';
          out.push({ row: { kind: 'update', id, at: mark.at, tone: lost ? 'was' : 'ask', word: lost ? (asks ? 'Asked you' : 'Needed you') : asks ? 'Asks you' : 'Needs you', title: n.title, ...(n.says && !(lost && !n.question) ? { says: n.says } : {}) } });
        }
        // An older place asked it first, and holds it.
        if (!q || q.places[0] !== mark.id || shown.has(q.id)) continue;
        shown.add(q.id);
        const own = drawn(id, mark.at, q);
        if (n.what !== 'stopped') out.push(own);
        else if (own.card) out[out.length - 1] = { ...out[out.length - 1]!, card: own.card };
        else out.push({ row: { ...own.row, id: `${id}:asked` } });
      }
      // What the woken turn put before the person itself.
      for (const t of turns) for (const q of list) if (homeOf(q) === t.id && q.state !== 'gone' && !shown.has(q.id)) shown.add(q.id) && out.push(drawn(`update:${t.id}:${q.id}`, t.ended?.at ?? t.startedAt, q));
      return out;
    },
  };
}

/** Whether a row ends the wake before it: the person or the hub spoke, or the conversation itself changed. */
const endsWake = (row: MarkedRow): boolean => row.kind === 'hub-mark' || (row.kind === 'message' && row.role === 'user') || (row.kind === 'event' && row.event.type !== 'subagent' && row.event.type !== 'moved');

/** What stays in the talk when the agent's own words fold: what it asks, what it made or put before the person, and how it stands. */
const STAYS: ReadonlySet<TimelineRow['kind']> = new Set<TimelineRow['kind']>(['ask', 'act', 'offer', 'form', 'tuned', 'note', 'proposed-plan', 'made', 'made-things', 'failure', 'context-compaction', 'sent-message', 'html-render', 'working']);

export interface NewsInput {
  readonly standing: Standing;
  /** What the reader opened: a wake's words, by `update:<turn>`. */
  readonly opened?: ReadonlySet<string> | undefined;
  /** Find reads every word, so while its bar is open every line is open. */
  readonly finding?: boolean | undefined;
}

/** The key that opens the words of the wake a turn answered. */
export const updateFold = (turn: string): string => `update:${turn}`;

/** One wake as its rows: its lines, what the last one opens, what stays in the talk, and the card. */
function wakeRows(mark: HubMark, rows: readonly TimelineRow[], { standing, opened, finding }: NewsInput): TimelineRow[] {
  const turns = standing.turnsOf(mark);
  const ended = turns.length > 0 && turns.every((t) => t.ended);
  const lines = standing.lines(mark, turns);
  const first = turns[0];
  const opens = first ? updateFold(first.id) : '';
  const expanded = finding === true || (ended && (opened?.has(opens) ?? false));
  const label = `${turns.at(-1)?.ended?.outcome === 'stopped' ? 'You stopped after' : 'Worked for'} ${took(turns.reduce((ms, t) => ms + (t.ended?.ms ?? 0), 0))}`;

  const note: TimelineRow[] = [];
  if (expanded) {
    const under = { under: true as const };
    const steps = rows.filter((r): r is TimelineRowOf<'turn-fold'> => r.kind === 'turn-fold');
    const reply = rows.findLast((r) => (r.kind === 'message' && r.role === 'assistant' && r.showMeta) || r.kind === 'assistant-meta');
    for (const row of rows) {
      if (STAYS.has(row.kind) || row.kind === 'read' || row.kind === 'assistant-meta' || (row.kind === 'turn-fold' && steps.length === 1)) continue;
      if (row.kind !== 'message' || row.role !== 'assistant') note.push({ ...row, ...under });
      else if (!NOTHING.test(row.text.trim())) note.push({ ...row, showMeta: false, stopped: false, ...under });
    }
    if (ended && first) {
      const sources = rows.flatMap((r) => (r.kind === 'read' ? r.sources : []));
      const read = new Set(sources.map((s) => s.address));
      const links = Object.assign({}, ...turns.map((t) => t.things?.links ?? {})) as NonNullable<Turn['things']>['links'];
      const about = [...new Set((mark.news ?? []).map((n) => n.key))].flatMap((key) => (links[key] && !read.has(key) ? [{ key, title: links[key].title ?? key, href: pathOf(links[key].url) }] : []));
      const said = reply?.kind === 'assistant-meta' || (reply?.kind === 'message' && reply.role === 'assistant') ? reply : undefined;
      const fold = steps.length === 1 ? steps[0] : undefined;
      note.push({ kind: 'update-foot', id: `update-foot:${mark.id}`, at: turns.at(-1)?.ended?.at ?? mark.at, label, ...(fold ? { steps: fold.turn } : {}), expanded: fold?.expanded ?? false, sources, about, ...(said && !NOTHING.test(said.text.trim()) ? { text: said.text } : {}), ...(said?.fork ? { fork: said.fork } : {}), ...under });
    }
  }

  const stays = rows.filter((r) => STAYS.has(r.kind));
  const out: TimelineRow[] = [];
  lines.forEach(({ row, card }, i) => {
    const end = i === lines.length - 1;
    out.push(end && ended ? { ...row, opens, expanded } : row);
    if (end) out.push(...note, ...stays);
    if (card) out.push(card);
  });
  // A wake whose turn has not ended yet, or never began, says nothing until it does.
  if (!lines.length) out.push(...(ended ? [{ kind: 'checked-in' as const, id: `checked-in:${mark.id}`, at: mark.at, label: `Checked in for ${took(turns.reduce((ms, t) => ms + (t.ended?.ms ?? 0), 0))}. Nothing new.`, opens, expanded }] : []), ...note, ...stays);
  const last = out.findLastIndex((r) => r.kind !== 'working');
  return out.map((row, i) => (i === last ? { ...row, last: true } : row));
}

/** Whether a message from another chat started no turn of its own: it reached one under way, or its turn has yet to begin. */
const joined = (mark: HubMark, standing: Standing): boolean => isChatNews(mark.news) && !standing.turnsOf(mark).length;

/** What another chat said, as its row. */
const chatRows = (mark: HubMark, starts: boolean): ChatMessageRow[] =>
  (mark.news ?? []).flatMap((n) => (n.what === 'chat' ? [{ kind: 'chat-message' as const, id: `chat-message:${mark.id}`, at: mark.at, chat: n.key, title: n.title, href: `${SPROUT_PAGE}/${encodeURIComponent(n.key)}`, says: n.says ?? '', ...(starts ? { starts: true as const } : {}) }] : []));

/** Whether a row is the agent's word that it has nothing to say. */
const saysNothing = (row: TimelineRow): boolean => ((row.kind === 'message' && row.role === 'assistant') || row.kind === 'assistant-meta') && NOTHING.test(row.text.trim());

/** The rows with each wake drawn as its lines, and the hub's own marks taken out. */
export function newsRows(rows: readonly MarkedRow[], input: NewsInput): TimelineRow[] {
  const out: TimelineRow[] = [];
  let answersChat = false;
  // Lines with nothing said between them read as one list.
  const put = (wake: readonly TimelineRow[]): void => {
    const above = out.at(-1);
    if (wake.length && above?.last && wake[0]?.kind !== 'chat-message') out[out.length - 1] = { ...above, last: 'near' };
    out.push(...wake);
  };
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index]!;
    if (row.kind !== 'hub-mark') {
      if (endsWake(row)) answersChat = false;
      if (!(answersChat && saysNothing(row))) out.push(row);
      continue;
    }
    if (!row.news) continue;
    if (isChatNews(row.news)) {
      const starts = !joined(row, input.standing);
      answersChat ||= starts;
      out.push(...chatRows(row, starts));
      continue;
    }
    if (row.aside) {
      put(wakeRows(row, [], input));
      continue;
    }
    answersChat = false;
    const mine: TimelineRow[] = [];
    // A message that reached this wake's turn stands after the wake's own lines.
    const heard: TimelineRow[] = [];
    for (let next = rows[index + 1]; next && (next.kind === 'hub-mark' ? next.aside || joined(next, input.standing) : !endsWake(next)); next = rows[index + 1]) {
      if (next.kind === 'hub-mark') heard.push(...(next.aside ? wakeRows(next, [], input) : chatRows(next, false)));
      else mine.push(next);
      index += 1;
    }
    put(wakeRows(row, mine, input));
    for (const r of heard) put([r]);
  }
  return out;
}
