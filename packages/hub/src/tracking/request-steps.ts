/**
 * What a request tells the people who follow it (VAN-3155 point 9). Every
 * asker watches it from the start, and every watcher is told each public
 * step: it was taken on, a reply, a question and its answer, resolved,
 * declined, a duplicate, withdrawn, open again, and the work it became
 * shipping. Each is a notice of the one kind `request`, written from the
 * event's public form alone (public-log.ts), so it says nothing the public
 * view does not show. The other way round, a word its asker adds tells the
 * request's owner and whoever holds it.
 */
import { answerWords, clip, notePart, ownerPeople, type Notice, type NoticeInput } from './notices.ts';
import { namesWork } from './gate.ts';
import { ALSO_ASKED, ASKER, askerCalled } from './asker-shape.ts';
import { itemAsk } from '../notify/ask.ts';
import { SOLVED_HEAD } from './hub-questions.ts';
import { stateOf, type KindDef } from './kinds.ts';
import type { EventData, ItemState } from './state.ts';

/** The events that may be a step; any other tells a follower nothing. */
const STEPS: ReadonlySet<EventData['type']> = new Set<EventData['type']>(['moved', 'noted', 'asked', 'answered']);
export const mayStep = (data: EventData): boolean => STEPS.has(data.type) || (data.type === 'note-audience' && data.audience === 'public');

/** One event as one follower is told of it. */
export interface StepInput {
  readonly def: KindDef;
  readonly before: ItemState | undefined;
  readonly after: ItemState;
  /** The event's public form. */
  readonly data: EventData;
  /** Who made it, as the public view names them. */
  readonly who: string;
  readonly byHub: boolean;
  /** The follower asked for it first. */
  readonly yours: boolean;
  /** The follower asked for it after the first. */
  readonly asks?: boolean;
  /** An open question asks the follower. */
  readonly asked?: boolean;
  readonly line?: NoticeInput['line'];
  readonly shipped?: NoticeInput['shipped'];
  /** The question whether it is solved that this event puts to the follower. */
  readonly solves?: string;
}

type Step = Pick<Notice, 'title' | 'text' | 'once' | 'ask' | 'solves'>;

const closed = (s: Pick<ItemState, 'class'> | undefined): boolean => s?.class === 'done' || s?.class === 'parked';

/** The step an event is, or none. */
export function stepOf(x: StepInput): Step | undefined {
  const { after, data, who } = x;
  const on = (does: string): string => `${who} ${does} on ${after.key}: ${clip(after.title, 120)}`;
  switch (data.type) {
    case 'moved':
      return moved(x, data);
    case 'noted':
      if (data.answer) return { title: `${after.key} has an answer: ${clip(after.title, 120)}`, text: clip(`${notePart(data)}${x.solves ? ` ${SOLVED_HEAD}` : ''}`), ...(x.solves ? { solves: x.solves } : {}) };
      return { title: on(who === ASKER || who === ALSO_ASKED ? 'wrote' : 'replied'), text: clip(notePart(data)) };
    case 'asked':
      return { title: on(x.asked ? 'asks you' : 'asked a question'), text: clip(data.text), once: `asked:${data.id}`, ...(x.asked ? { ask: itemAsk(after, { ...data, agent: null, run: null }) } : {}) };
    case 'answered':
      return { title: on('answered'), text: clip(answerWords(x.before, data) || 'The question on it is answered.') };
    default:
      return undefined;
  }
}

type Move = Extract<EventData, { type: 'moved' }>;

/** Whether a move is a step by itself, with no word beside it: it takes the request on, closes it, or opens it again. Its first is a first answer (targets.ts). */
export function movesStep(def: KindDef, d: Move, from: ItemState['class'] | undefined): boolean {
  const over = (c: ItemState['class'] | undefined): boolean => c === 'done' || c === 'parked';
  return over(d.class) !== over(from) || (over(d.class) && d.class !== from) || def.moves.some((m) => m.from === d.from && m.to === d.to && namesWork(m));
}

function moved(x: StepInput, d: Move): Step | undefined {
  const { def, before, after, who, byHub, yours, line, shipped, solves } = x;
  const title = clip(after.title, 120);
  const into = stateOf(def, d.to)?.text ?? d.to;
  const it = yours ? 'your request' : x.asks ? 'the request you joined' : 'the request';
  const note = d.note && !byHub ? ` ${d.note}` : '';
  if (d.quiet) return { title: `${after.key} is closed for now: ${title}`, text: clip(d.note ?? '') };
  if (closed(before) && !closed(after)) return { title: `${after.key} is open again: ${title}`, text: clip(`${who} moved ${it} from ${stateOf(def, d.from)?.text ?? d.from} back to ${into}.${note}`) };
  if (!movesStep(def, d, before?.class)) return note ? { title: `${who} replied on ${after.key}: ${title}`, text: clip(note) } : undefined;
  const cited = line ? ` It goes against a line of ${line.ref}: "${line.quote}"${/[.!?]$/.test(line.quote) ? '' : '.'}` : '';
  const done = shipped?.length ? ` What it became is done: ${shipped.join('; ')}.` : '';
  // A question of its own says how to answer back.
  const back = !solves && (yours || x.asks) ? def.moves.find((m) => m.from === d.to && m.who?.includes('asker') && closed(after)) : undefined;
  const more = back ? ` You can ${back.label ?? 'move it back'} with what it missed, and its owner reads that.` : '';
  return { title: `${after.key} is ${into.toLowerCase()}: ${title}`, text: clip(`${who} moved ${it} to ${into}.${done}${cited}${note}${solves ? ` ${SOLVED_HEAD}` : more}`), ...(solves ? { solves } : {}) };
}

/** What someone who asked for the request, or who is on its mail thread, adds to it goes to its owner, whoever holds it, and whoever asked what they answer. */
export function askersWords({ def, before, after, data, actor, teams }: NoticeInput): Notice[] {
  const called = askerCalled(after, actor.userId) ?? (data.type === 'noted' && data.mailed ? (actor.name ?? actor.label) : undefined);
  if (!called) return [];
  const title = clip(after.title, 120);
  const to = [...ownerPeople(after.owner, teams), ...after.holders, ...(after.claim ? [after.claim.userId] : [])];
  if (data.type === 'noted') return data.audience === 'public' ? [{ kind: 'request', to, title: `${called} wrote on ${after.key}: ${title}`, text: clip(notePart(data)) }] : [];
  if (data.type === 'answered') {
    const by = before?.questions.find((q) => q.id === data.asked)?.by;
    return [{ kind: 'request', to: [...(by ? [by] : []), ...to], title: `${called} answered on ${after.key}: ${title}`, text: clip(answerWords(before, data) || 'The question on it is answered.') }];
  }
  if (data.type !== 'moved' || (!closed(after) && !closed(before))) return [];
  const into = stateOf(def, data.to)?.text ?? data.to;
  return [{ kind: 'request', to, title: closed(after) ? `${after.key} is ${into.toLowerCase()}: ${title}` : `${after.key} was answered back: ${title}`, text: clip(`${called} moved it to ${into}.${data.note ? ` ${data.note}` : ''}`) }];
}

/** What someone hears when a request is theirs by another person's hand: filed for them, or they were added to it. One a merge brought reads the merge's public line. */
export function broughtIn({ after, data, actor }: NoticeInput): Notice[] {
  const title = clip(after.title, 120);
  const tell = (to: string, head: string, text: string): Notice[] => (to === actor.userId ? [] : [{ kind: 'request', to: [to], title: head, text: clip(text), follows: after.id }]);
  // A customer's own mail is theirs already: they read where it stands, not who filed it.
  if (data.type === 'created' && data.came?.at && after.askerId) return tell(after.askerId, `We have your mail: ${title}`, `It is on our list as ${after.key}. You hear each step here. To add something, answer this mail.`);
  if (data.type === 'created' && data.filedBy && after.askerId) return tell(after.askerId, `${after.key} was filed for you: ${title}`, `${actor.name ?? actor.label} filed it as yours. You hear each step, and you may answer, add a note, or withdraw it.`);
  if (data.type !== 'joined' || data.how !== 'added') return [];
  return tell(data.userId, `You were added to ${after.key}: ${title}`, `${askerCalled(after, actor.userId) ?? actor.name ?? actor.label} said you want this too. You hear each step, and you may add a note.`);
}

/** A request an item came from or proves, and who follows it. */
export interface FollowedRequest {
  readonly id: string;
  readonly key: string;
  readonly workspaceId: string;
  readonly title: string;
  readonly watchers: readonly string[];
  /** It still waits on more of its work. */
  readonly waits: boolean;
  /** Someone outside the organization asked for it, so the work's own title stays with the team. */
  readonly quiet?: true;
}

/** The work a request became is done: each request's followers are told, by the work's title alone, and never what it is when the work is in a restricted space or a person's own. Its last piece is told by the resolve it makes. */
export const shippedNotices = (work: Pick<ItemState, 'id' | 'title'>, requests: readonly FollowedRequest[], quiet: boolean): Notice[] =>
  requests.map((r) => ({
    kind: 'request' as const,
    to: r.watchers,
    title: `Work for ${r.key} is done: ${clip(r.title, 120)}`,
    text: clip(`${quiet || r.quiet ? 'Work in a space of its own' : work.title}. ${r.waits ? 'More of the work this request became is still open.' : 'It is work this request became.'}`),
    once: `asked-done:${r.key}:${work.id}`,
    follows: r.id,
    about: { key: r.key, workspaceId: r.workspaceId },
  }));
