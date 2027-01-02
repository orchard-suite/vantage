/**
 * Who an item event tells, and what (VAN-6001). One pure function reads an
 * event with the item before and after it and answers the notices it makes:
 * each a kind, the people it goes to, a title, and a short text a Teams card
 * can show. A notice goes to the people the item names for its kind, never
 * to an agent, and never to the person who made the event (VAN-6003). An
 * agent acts for its person, so its events are theirs too: they reach that
 * person only when the agent asks them to act, by a move that waits on them
 * or a question (VAN-3137), or when the work they started ends.
 */
import type { Audience } from './audience.ts';
import { askersMoving, isAsker } from './asker-shape.ts';
import { valuesLine } from '@vantage/mcp';
import { BUILT_IN_ROLES, type JobAct } from '@vantage/model';
import { rootOf, stateOf, takesBack, type KindDef } from './kinds.ts';
import { jobHere, personBarred, shapedMoves, type Members } from './gate.ts';
import { movesOnFirst } from './triage-states.ts';
import type { SomeLevels } from './steps.ts';
import { dueOf } from './due.ts';
import type { EventData, ItemState, Owner } from './state.ts';
import { STEP_FOUND } from './question-shape.ts';
import { selfStartHeld } from './plan-auto.ts';
import type { ItemNoticeKind } from './notice-kinds.ts';
import { asks } from './questions.ts';
import type { CitedLine } from './align-shape.ts';
import { itemAsk, type NoticeAsk } from '../notify/ask.ts';


export interface Notice {
  readonly kind: ItemNoticeKind;
  /** The people told, by user id. */
  readonly to: readonly string[];
  readonly title: string;
  /** A sentence or two; the link to the item goes beside it. */
  readonly text: string;
  /** Set on a notice sent once per thing it is about: the second one with the same key is not stored. */
  readonly once?: string;
  /** The question it asks each of its people, which it carries to where they are. */
  readonly ask?: NoticeAsk;
  /** The part of the item's page it opens, by the id of the act that waits there; a question's own opens its card. */
  readonly at?: string;
  /** It asks its one person whether the request is solved, by the question's id: its mail carries the two answers. */
  readonly solves?: string;
  /** The note it is about, by id: its link opens the item's page there. */
  readonly note?: number;
  /** Who reads the note's words, where the event says; the thread's own reader otherwise. */
  readonly audience?: Audience;
  /** The request, by id, each of its people follows: told to someone who never signed in too, with the way to stop (VAN-3155). */
  readonly follows?: string;
  /** It asks nothing of its people and answers nothing they asked: it stands in their inbox, and no email goes to whoever has one. */
  readonly news?: true;
  /** The item it links to, when that is another than the event's: a request, for the work it became. */
  readonly about?: { readonly key: string; readonly workspaceId: string };
}

/** What the rules need besides the event: who the kind's roles and the item's teams resolve to, and what the event's words name. */
export interface NoticeInput {
  readonly def: KindDef;
  readonly before: ItemState | undefined;
  readonly after: ItemState;
  readonly data: EventData;
  readonly members: Members;
  /** The people in each team the item or its roles name, by team id. */
  readonly teams: ReadonlyMap<string, readonly string[]>;
  /** Who made the event: their person, whether they made it themselves or an agent did for them, and whether the hub made it on the item's proof. */
  readonly actor: { readonly userId: string | null; readonly person: boolean; readonly hub?: boolean; readonly label: string; /** The person alone, with no word of an agent that acted for them. */ readonly name?: string };
  /** The people the event's note mentions, by user id. */
  readonly mentioned?: readonly string[];
  /** For a note that answers a thread, or a thread settled: who began it, and everyone who wrote in it (note-names.ts). */
  readonly thread?: { readonly by: string | null; readonly people: readonly string[] };
  /** The name of the item's scope in the tree, for words a person reads; the scope's id when the tree does not name it. */
  readonly scopeName?: string;
  readonly today: string;
  readonly soonDays: number;
  /** The item's workspace turns self approval off (VAN-2031). */
  readonly selfOff?: boolean;
  /** What the jobs installed and on in the item's space do (VAN-3134). */
  readonly jobs?: readonly JobAct[];
  /** Who does each step in the item's space (VAN-3135). */
  readonly steps?: SomeLevels;
  /** The line the item's alignment says it goes against, while that alignment stands (VAN-3149). */
  readonly line?: CitedLine;
  /** For a request its asker answered back: the person who made the move that parked it, or the person their agent acted for. */
  readonly decider?: string;
  /** For a request its proof resolved: the work it became that is done, by title (VAN-3155). */
  readonly shipped?: readonly string[];
  /** For a request this write resolved: the question whether it is solved that asks each person, by their id. */
  readonly solves?: ReadonlyMap<string, string>;
}

const STARTED = ' has started';
/** The title of the news that a plan started by itself. */
export const planStarted = (title: string): string => `${clip(title, 120)}${STARTED}`;
/** Whether a notice is that news. */
export const isPlanStarted = (title: string): boolean => title.endsWith(STARTED);

/** The longest text a notice carries, so a card shows it whole. */
export const NOTICE_TEXT_MAX = 280;

export const clip = (s: string, max = NOTICE_TEXT_MAX): string => {
  const one = s.replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 3).trimEnd()}...` : one;
};

/** The people an owner stands for: the person, or the team's members. */
export function ownerPeople(owner: Owner | null, teams: ReadonlyMap<string, readonly string[]>): string[] {
  if (!owner) return [];
  return owner.kind === 'user' ? [owner.id] : [...(teams.get(owner.id) ?? [])];
}

/** The teams the rules may need: the owner's, and those a kind's roles name. */
export function teamsNamed(after: Pick<ItemState, 'owner' | 'questions'>, members: Members): string[] {
  const out = new Set<string>();
  if (after.owner?.kind === 'team') out.add(after.owner.id);
  for (const q of after.questions) q.to.forEach((o) => o.kind === 'team' && out.add(o.id));
  for (const m of members.values()) m.teams.forEach((t) => out.add(t));
  return [...out];
}

/** A due-soon or overdue notice for an item, to its owner, holders, and watchers. */
export function dueNotice(item: Pick<ItemState, 'id' | 'key' | 'title' | 'owner' | 'holders' | 'watchers'>, status: 'soon' | 'overdue', date: string, teams: ReadonlyMap<string, readonly string[]>): Notice {
  const kind = status === 'overdue' ? 'overdue' : 'due-soon';
  return {
    kind,
    to: [...ownerPeople(item.owner, teams), ...item.holders, ...item.watchers],
    title: status === 'overdue' ? `${item.key} is overdue: ${clip(item.title, 120)}` : `${item.key} is due soon: ${clip(item.title, 120)}`,
    text: status === 'overdue' ? `It was due ${date} and is not done.` : `It is due ${date}.`,
    once: `${kind}:${item.id}:${date}`,
  };
}

/**
 * The moves out of an item's state that wait on a person (VAN-6007), the one
 * list the Desk and a waiting notice both read: none on a done item, and
 * never a move that only takes work back (VANR-398); a move on comes before
 * a move that parks it.
 */
function movesThatWait(def: KindDef, item: ItemState, jobs: readonly JobAct[] | undefined, steps: SomeLevels | undefined): ReturnType<typeof shapedMoves> {
  if (item.class === 'done') return [];
  return movesOnFirst(def, shapedMoves(def, { ...(steps ? { steps } : {}) }).filter((x) => x.from === item.state && jobHere(x, { jobs }) && !takesBack(def, x)));
}

/** Whether a move waits on its asker: never one that parks what they asked, a withdraw or a repeat they say it is (VAN-3155), which is theirs to make and nobody waits for it. */
const waitsOnAsker = (def: KindDef, m: { readonly to: string }): boolean => stateOf(def, m.to)?.class !== 'parked';

/** The people each move that waits names, by its roles: the owner, the asker, and the kind's own roles, less those it bars (VAN-2031). */
function waitingFor(input: NoticeInput): Map<string, string[]> {
  const { def, after, members, teams } = input;
  const out = new Map<string, string[]>();
  for (const m of movesThatWait(def, after, input.jobs, input.steps)) {
    const who = new Set<string>();
    for (const role of m.who ?? []) {
      if (role === 'owner') ownerPeople(after.owner, teams).forEach((u) => who.add(u));
      else if (role === 'asker') {
        if (waitsOnAsker(def, m)) askersMoving(after).forEach((u) => who.add(u));
      } else if (!BUILT_IN_ROLES.includes(role)) {
        const r = members.get(role);
        r?.users.forEach((u) => who.add(u));
        r?.teams.forEach((t) => (teams.get(t) ?? []).forEach((u) => who.add(u)));
      }
    }
    for (const u of who) {
      if (personBarred(m, after, u, input.selfOff)) continue;
      out.set(u, [...(out.get(u) ?? []), m.label ?? `move it to ${stateOf(def, m.to)?.text ?? m.to}`]);
    }
  }
  return out;
}

/**
 * What an item waits on one person to do, by the same rules a waiting
 * notice follows: answer a question open on it that asks them (VAN-3137),
 * or each move that waits a role of theirs names (the owner, the asker, or
 * a role the kind declares), less an approval of their own submission and
 * a review of their own work where self approval is off (VAN-2031). Empty
 * when it waits on them for nothing.
 */
export function waitsOn(def: KindDef, item: ItemState, caller: { readonly userId: string; readonly teamIds: readonly string[] }, members: Members, selfOff?: boolean, jobs?: readonly JobAct[], steps?: SomeLevels): string[] {
  if (item.class === 'done') return [];
  const mineOwner = item.owner ? (item.owner.kind === 'user' ? item.owner.id === caller.userId : caller.teamIds.includes(item.owner.id)) : false;
  if (item.questions.some((q) => asks(q, caller))) return ['answer its question'];
  const out: string[] = [];
  for (const m of movesThatWait(def, item, jobs, steps)) {
    const named = (m.who ?? []).some((role) => {
      if (role === 'owner') return mineOwner;
      if (role === 'asker') return askersMoving(item).includes(caller.userId) && waitsOnAsker(def, m);
      if (BUILT_IN_ROLES.includes(role)) return false;
      const r = members.get(role);
      return !!r && (r.users.has(caller.userId) || caller.teamIds.some((t) => r.teams.has(t)));
    });
    if (!named || personBarred(m, item, caller.userId, selfOff)) continue;
    out.push(m.label ?? `move it to ${stateOf(def, m.to)?.text ?? m.to}`);
  }
  return out;
}

/** A request its asker answered back waits on whoever closed it, and on its owner (VAN-3155). */
function answeredBack({ def, before, after, data, actor, teams, decider }: NoticeInput): Notice[] {
  if (data.type !== 'moved' || rootOf(def) !== 'request' || !isAsker(after, actor.userId)) return [];
  if ((before?.class !== 'parked' && before?.class !== 'done') || after.class === 'parked' || after.class === 'done') return [];
  const to = [...new Set([...(decider ? [decider] : []), ...ownerPeople(after.owner, teams)])].filter((u) => u !== actor.userId);
  return to.length ? [{ kind: 'waiting', to, title: `${after.key} was answered back: ${clip(after.title, 120)}`, text: clip(`${actor.label} answered the ${stateOf(def, data.from)?.text.toLowerCase() ?? data.from} with what it missed.${data.note ? ` ${data.note}` : ''}`) }] : [];
}

/**
 * Whoever started the work hears it end (ORC-0069 point 9), whether its run
 * finished it, parked it, or its proof closed it. One notice, in place of the
 * news that it shipped. A session that walked in works for a person who is
 * there, and a person's own move is no news to them.
 */
function ended({ def, before, after, data, actor }: NoticeInput): Notice[] {
  if (data.type !== 'moved' || !after.go || after.go.walkIn || actor.person || before?.class === after.class) return [];
  if (after.class !== 'done' && after.class !== 'parked') return [];
  const into = stateOf(def, data.to)?.text ?? data.to;
  return [{ kind: 'ended', to: [after.go.by], title: `${after.key} ${after.class === 'done' ? 'is done' : 'stopped'}: ${clip(after.title, 120)}`, text: clip(`The work you started ended in ${into}.${data.note ? ` ${data.note}` : ''}`) }];
}

/** A note's words, and how many files came with it. */
export const notePart = (d: Extract<EventData, { type: 'noted' }>): string => `${d.text}${d.files?.length ? ` ${d.files.length === 1 ? 'A file is' : `${d.files.length} files are`} with it.` : ''}`;

/** What an answer says: the pick, the words, the values, and how many pictures. */
export function answerWords(before: ItemState | undefined, d: Extract<EventData, { type: 'answered' }>): string {
  const q = before?.questions.find((x) => x.id === d.asked);
  return [d.answer ?? d.picks?.join(', '), d.text, d.values ? valuesLine(q?.fields, d.values) : undefined, d.files?.length ? (d.files.length === 1 ? 'a picture is on it' : `${d.files.length} pictures are on it`) : undefined, d.verify ? `now check it yourself: ${d.verify}` : undefined].filter(Boolean).join(': ');
}

function eventNotices(input: NoticeInput): Notice[] {
  const { def, before, after, data, teams, actor } = input;
  const k = after.key;
  const title = clip(after.title, 120);
  const by = actor.label;
  const out: Notice[] = [];
  const due = (): void => {
    const d = dueOf(after.labels, after.class, input.today, input.soonDays);
    if (d?.overdue || d?.soon) out.push(dueNotice(after, d.overdue ? 'overdue' : 'soon', d.date, teams));
  };
  const mention = (note: string, at?: number, audience?: Audience): void => {
    if (input.mentioned?.length) out.push({ kind: 'mention', to: input.mentioned, title: `${by} mentioned you on ${k}: ${title}`, text: clip(note), ...(at === undefined ? {} : { note: at }), ...(audience ? { audience } : {}) });
  };
  /** A reply that waits for a person's Send is its request's owner's to read, and whoever holds it. */
  const draftWaits = (words: string, note: number): Notice => ({ kind: 'waiting', to: [...ownerPeople(after.owner, teams), ...after.holders], title: `${k} has a draft reply to send: ${title}`, text: clip(words), note, audience: 'team' });
  const waiting = (verb: string, note: string | undefined): Notice[] => {
    const groups = new Map<string, string[]>();
    for (const [u, labels] of waitingFor(input)) groups.set(labels.join(' or '), [...(groups.get(labels.join(' or ')) ?? []), u]);
    return [...groups].map(([labels, to]) => ({ kind: 'waiting' as const, to, title: `${k} needs you: ${title}`, text: clip(`It needs you to ${labels}. ${by} ${verb} ${stateOf(def, after.state)?.text ?? after.state}.${note ? ` ${note}` : ''}`) }));
  };
  switch (data.type) {
    case 'created': {
      // A new insight goes to its owner, the scope's steward, as what the data shows (VAN-3032); that one notice stands for being given it.
      if (rootOf(def) === 'insight') {
        out.push({ kind: 'insight', to: ownerPeople(after.owner, teams), title: `Vantage noticed something${after.scope ? ` in ${input.scopeName ?? after.scope}` : ''}: ${title}`, text: clip(`Open ${k} to follow up on it, or to say why it is fine.`) });
        break;
      }
      // A new item that already waits on someone, a proposal on its owner, tells them so, and that one notice stands for being given it.
      const waits = waiting('made it in', undefined);
      const told = new Set(waits.flatMap((w) => w.to));
      if (after.owner) out.push({ kind: 'assigned', to: ownerPeople(after.owner, teams).filter((u) => !told.has(u)), title: `${by} gave you ${k}: ${title}`, text: `You own ${k} now.` });
      out.push(...waits);
      due();
      break;
    }
    case 'assigned':
      if (data.owner) out.push({ kind: 'assigned', to: ownerPeople(data.owner, teams), title: `${by} gave you ${k}: ${title}`, text: `You own ${k} now.` });
      break;
    case 'delegated':
      if (data.to) out.push({ kind: 'delegated', to: data.to.userId ? [data.to.userId] : ownerPeople(after.owner, teams), title: `${by} handed ${k} to your agents: ${title}`, text: data.to.agentId ? `One of your agents can start on ${k} now.` : `Your agents can start on ${k} now.` });
      break;
    case 'unasked':
      // A card a standing rule took off its person's Inbox is news to them once, with what the hub did and the way back (ask-rules.ts).
      out.push({ kind: 'proof', to: ownerPeople(after.owner, teams), title: `${k} is off your Inbox: ${title}`, text: clip(data.note) });
      break;
    case 'changed':
      // A due day comes from `due`, or a goal's quarter in its year (VAN-3085).
      if (data.labels && ['due', 'quarter', 'year'].some((l) => data.labels![l] !== undefined && data.labels![l] !== null)) due();
      break;
    case 'noted': {
      const at = data.re ?? after.position;
      if (data.draft) out.push(draftWaits(data.text, after.position));
      const audience = data.audience ?? 'team';
      mention(data.text, at, audience);
      // An answer tells the others in its thread; whoever it names is told that instead.
      const others = (input.thread?.people ?? []).filter((u) => !input.mentioned?.includes(u));
      if (others.length) out.push({ kind: 'note', to: others, title: `${by} answered a note on ${k}: ${title}`, text: clip(notePart(data)), note: at, audience });
      break;
    }
    case 'note-edited':
      mention(data.text, data.note);
      break;
    case 'note-settled':
      if (input.thread?.by) out.push({ kind: 'note', to: [input.thread.by], title: `${by} settled your note on ${k}: ${title}`, text: clip(data.outcome || 'It is settled.'), note: data.note });
      break;
    case 'asked':
      // A question tells the people it asks, and those who watch the item (VAN-3137).
      const asked = data.to.flatMap((o) => ownerPeople(o, teams));
      out.push({ kind: 'question', to: asked, title: `${by} asks you on ${k}: ${title}`, text: clip(data.text), once: `asked:${data.id}`, ask: itemAsk(after, { ...data, agent: data.agent ?? null, run: data.run ?? null }) });
      // A watcher is told a question is open, never that it is theirs to answer.
      out.push({ kind: 'question', to: after.watchers.filter((u) => !asked.includes(u)), title: `${by} asked a question on ${k}: ${title}`, text: clip(data.text), once: `asked:${data.id}` });
      break;
    case 'answered': {
      // An answer tells whoever asked, the item's holders, and its watchers, so the work goes on.
      const q = before?.questions.find((x) => x.id === data.asked);
      const said = answerWords(before, data);
      out.push({ kind: 'answered', to: [...(q?.by ? [q.by] : []), ...after.holders, ...(after.claim ? [after.claim.userId] : []), ...after.watchers, ...(q?.approval?.draft !== undefined ? ownerPeople(after.owner, teams) : [])], title: data.answer === STEP_FOUND ? `The hub found a step done on ${k}: ${title}` : `${by} answered on ${k}: ${title}`, text: clip(data.answer === STEP_FOUND ? (data.text ?? STEP_FOUND) : said || 'The question on it is answered.') });
      if (data.text) mention(data.text);
      break;
    }
    case 'rated':
      // A good mark with nothing said is a number for the count; one that says something, or a low one, is for whoever worked it.
      if (data.text || data.stars <= 2) out.push({ kind: 'answered', to: [...(after.owner ? ownerPeople(after.owner, teams) : []), ...after.holders], title: `${by} gave ${k} ${data.stars} of 5: ${title}`, text: clip(data.text || 'They said nothing more.') });
      break;
    case 'withdrawn': {
      // A withdrawal tells the people the question asked, so it leaves their Desk with a reason, and the item's holders.
      const q = before?.questions.find((x) => x.id === data.asked);
      out.push({ kind: 'answered', to: [...(q ? q.to.flatMap((o) => ownerPeople(o, teams)) : []), ...after.holders, ...(after.claim ? [after.claim.userId] : [])], title: `${by} withdrew the question on ${k}: ${title}`, text: clip(data.note) });
      break;
    }
    case 'moved': {
      if (data.draft && data.note) out.push(draftWaits(data.note, after.position));
      if (actor.hub) {
        // Nobody made a move the proof made, so the people the item names hear it as news (VAN-3009), beside any move it now waits for.
        const into = stateOf(def, data.to)?.text ?? data.to;
        const waits = waiting('moved it to', data.note);
        const told = new Set(waits.flatMap((w) => w.to));
        const reopened = before && before.class === 'done' && after.class !== 'done';
        const proofOf = /\(([^)]*)\)$/.exec(data.note ?? '');
        // Work that stops goes back, or rests, quietly: the run's end already told its owner of work left open (VAN-3136, VAN-3164).
        // A proposal the hub closed is told by its own news, never as work that shipped.
        // Work that came off the shelf is news to its people: the hub brought it back, and nothing started it (VAN-3180).
        if (stateOf(def, data.from)?.aside) out.push({ kind: 'proof', to: [...ownerPeople(after.owner, teams), ...after.holders, ...after.watchers].filter((u) => !told.has(u)), title: `${k} came off the shelf: ${title}`, text: clip(data.note ?? `Vantage moved it back to ${into}.`) });
        else if (rootOf(def) === 'plan' && after.auto?.ran && after.class === 'in-progress') {
          // A plan that started by itself with nothing to change is the morning's news; one with changes to approve asks for them, and that ask is the news.
          if (selfStartHeld(after)) out.push({ kind: 'proof', to: [after.auto.by], title: planStarted(after.title), text: clip(data.note ?? '') });
        } else if (rootOf(def) !== 'proposal' && ((after.class !== 'not-started' && !stateOf(def, data.to)?.rest) || before?.class === 'done')) out.push({ kind: 'proof', to: [...ownerPeople(after.owner, teams), ...after.holders, ...after.watchers].filter((u) => !told.has(u)), title: reopened ? `${k} reopened: ${title}` : after.class === 'done' ? `${k} shipped: ${title}` : `${k} moved to ${into}: ${title}`, text: clip(`${reopened ? 'Some of its work is open again, so Vantage' : 'Vantage'} moved it from ${stateOf(def, data.from)?.text ?? data.from} to ${into}${proofOf ? `. Based on: ${proofOf[1]}` : ''}.`) });
        out.push(...waits);
      } else out.push(...waiting('moved it to', data.note));
      // One notice to a person: whoever a waiting move already told hears no second one.
      const heard = new Set(out.filter((n) => n.kind === 'waiting').flatMap((n) => n.to));
      out.push(...answeredBack(input).flatMap((n) => (n.kind === 'waiting' ? (n.to.some((u) => !heard.has(u)) ? [{ ...n, to: n.to.filter((u) => !heard.has(u)) }] : []) : [n])));
      // The end of their own start stands for the news that it shipped; a move that waits on them stands for the end.
      const over = ended(input).filter((n) => !n.to.some((u) => heard.has(u)));
      const by = new Set(over.flatMap((n) => n.to));
      if (over.length) out.splice(0, out.length, ...out.map((n) => (n.kind === 'proof' ? { ...n, to: n.to.filter((u) => !by.has(u)) } : n)), ...over);
      if (data.note && !actor.hub) mention(data.note);
      break;
    }
  }
  return out;
}

/** The kinds by which an agent reaches its own person: it asks them to act, or the work they started ended. Every other event of its own is news its person already has. */
const TELLS_ITS_PERSON: readonly ItemNoticeKind[] = ['waiting', 'question', 'ended'];

/**
 * The notices one event makes. Each goes to its people once, never to the
 * person who made the event, whether they made it themselves or an agent
 * made it for them, unless that agent asks them to act or ends what they
 * started.
 */
export function noticesOf(input: NoticeInput): Notice[] {
  const { actor } = input;
  return eventNotices(input)
    .map((n) => {
      const self = actor.person || !TELLS_ITS_PERSON.includes(n.kind) ? actor.userId : null;
      return { ...n, to: [...new Set(n.to)].filter((u) => u !== self && !u.startsWith('app:')) };
    })
    .filter((n) => n.to.length > 0);
}
