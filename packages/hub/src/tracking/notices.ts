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
import { valuesLine } from '@vantage/mcp';
import { BUILT_IN_ROLES, type JobAct } from '@vantage/model';
import { rootOf, stateOf, takesBack, type KindDef } from './kinds.ts';
import { jobHere, namesWork, personBarred, shapedMoves, type Members } from './gate.ts';
import { movesOnFirst } from './triage-states.ts';
import type { SomeLevels } from './steps.ts';
import { dueOf } from './due.ts';
import type { EventData, ItemState, Owner } from './state.ts';
import { STEP_FOUND } from './question-shape.ts';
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
  readonly actor: { readonly userId: string | null; readonly person: boolean; readonly hub?: boolean; readonly label: string };
  /** The people the event's note mentions, by user id. */
  readonly mentioned?: readonly string[];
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
  /** For work that just finished: the requests it came from, each with its asker (VAN-3149). */
  readonly asked?: readonly AskedFrom[];
  /** The finished work is in a restricted space, or a person's own: whoever asked is told it is done, never what it is (VAN-3155 point 12). */
  readonly quiet?: true;
  /** For a request its proof resolved: the work it became that is done, as `KEY title` (VAN-3155). */
  readonly shipped?: readonly string[];
}

/** A request an item came from, and who asked it. */
export interface AskedFrom {
  readonly key: string;
  readonly workspaceId: string;
  readonly title: string;
  readonly askerId: string;
}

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
 * never a move that only takes work back (VANR-398) or an asker's withdraw;
 * a move on comes before
 * a move that parks it.
 */
function movesThatWait(def: KindDef, item: ItemState, jobs: readonly JobAct[] | undefined, steps: SomeLevels | undefined): ReturnType<typeof shapedMoves> {
  if (item.class === 'done') return [];
  return movesOnFirst(def, shapedMoves(def, { ...(steps ? { steps } : {}) }).filter((x) => x.from === item.state && jobHere(x, { jobs }) && !takesBack(def, x) && !withdraws(def, x)));
}

/** Whether a move is the asker's way out, a withdraw that parks what they asked (VAN-3155): theirs to make, never a wait on them. */
const withdraws = (def: KindDef, m: { readonly to: string; readonly who?: readonly string[] | undefined }): boolean => (m.who ?? []).length > 0 && (m.who ?? []).every((w) => w === 'asker') && stateOf(def, m.to)?.class === 'parked';

/** The people each move that waits names, by its roles: the owner, the asker, and the kind's own roles, less those it bars (VAN-2031). */
function waitingFor(input: NoticeInput): Map<string, string[]> {
  const { def, after, members, teams } = input;
  const out = new Map<string, string[]>();
  for (const m of movesThatWait(def, after, input.jobs, input.steps)) {
    const who = new Set<string>();
    for (const role of m.who ?? []) {
      if (role === 'owner') ownerPeople(after.owner, teams).forEach((u) => who.add(u));
      else if (role === 'asker' && after.askerId) who.add(after.askerId);
      else if (!BUILT_IN_ROLES.includes(role)) {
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
      if (role === 'asker') return item.askerId === caller.userId;
      if (BUILT_IN_ROLES.includes(role)) return false;
      const r = members.get(role);
      return !!r && (r.users.has(caller.userId) || caller.teamIds.some((t) => r.teams.has(t)));
    });
    if (!named || personBarred(m, item, caller.userId, selfOff)) continue;
    out.push(m.label ?? `move it to ${stateOf(def, m.to)?.text ?? m.to}`);
  }
  return out;
}

type Move = Extract<EventData, { type: 'moved' }>;

/** The kind's move an event made: of two between the same states, the hub's is the one proof makes. */
const madeBy = (def: KindDef, d: Move, hub: boolean): KindDef['moves'][number] | undefined => {
  const pair = def.moves.filter((m) => m.from === d.from && m.to === d.to);
  return pair.find((m) => !!m.who?.includes('proof') === hub) ?? pair[0];
};

/** Whether a move is the asker's to make: a withdraw, or an answer back. */
const askersOwn = (def: KindDef, d: Move, hub: boolean): boolean => !!madeBy(def, d, hub)?.who?.includes('asker');

/** Whether a move on a request tells its asker what became of it: it closes it, or takes it on as named work. Its first is a first answer (targets.ts). */
export function tellsAsker(def: KindDef, d: Move, from: ItemState['class'] | undefined, hub: boolean): boolean {
  if (from === d.class || askersOwn(def, d, hub)) return false;
  const move = madeBy(def, d, hub);
  return d.class === 'done' || d.class === 'parked' || (!!move && namesWork(move));
}

/**
 * A request's asker hears what became of it (VAN-3149, VAN-3155): the move
 * that takes it on, naming its work, and the move that resolves or parks
 * it, with its note, what shipped when its proof resolved it, the line it
 * was declined on when its alignment quotes one, and the move that answers
 * back where the kind gives its asker one. Their own move tells them
 * nothing, and an answer back reaches whoever closed it and its owner.
 */
function decided({ def, before, after, data, actor, line, teams, decider, shipped }: NoticeInput): Notice[] {
  if (data.type !== 'moved' || rootOf(def) !== 'request' || !after.askerId || before?.class === after.class) return [];
  if (askersOwn(def, data, !!actor.hub)) {
    if (before?.class !== 'parked' && before?.class !== 'done') return [];
    const to = [...new Set([...(decider ? [decider] : []), ...ownerPeople(after.owner, teams)])].filter((u) => u !== actor.userId);
    return to.length ? [{ kind: 'waiting', to, title: `${after.key} was answered back: ${clip(after.title, 120)}`, text: clip(`${actor.label} answered the ${stateOf(def, data.from)?.text.toLowerCase() ?? data.from} with what it missed.${data.note ? ` ${data.note}` : ''}`) }] : [];
  }
  if (!tellsAsker(def, data, before?.class, !!actor.hub)) return [];
  const into = stateOf(def, data.to)?.text ?? data.to;
  const back = def.moves.find((m) => m.from === data.to && m.who?.includes('asker'));
  const cited = after.class === 'parked' && line ? ` It goes against a line of ${line.ref}: "${line.quote}"${/[.!?]$/.test(line.quote) ? '' : '.'}` : '';
  const done = shipped?.length ? ` What it became is done: ${shipped.join('; ')}.` : '';
  const more = back ? ` You can ${back.label ?? 'move it back'} with what it missed, and its owner reads that.` : '';
  return [{ kind: 'request', to: [after.askerId], title: `${after.key} is ${into.toLowerCase()}: ${clip(after.title, 120)}`, text: clip(`${actor.label} moved your request to ${into}.${done}${cited}${actor.hub ? '' : data.note ? ` ${data.note}` : ''}${more}`) }];
}

/**
 * A request's asker hears when the work it became is done (VAN-3149): the
 * request closed when it was accepted, and the work that came from it is
 * where it stands after that.
 */
function finished({ before, after, data, asked, quiet }: NoticeInput): Notice[] {
  if (data.type !== 'moved' || after.class !== 'done' || before?.class === 'done' || !asked?.length) return [];
  return asked.map((r) => ({ kind: 'request' as const, to: [r.askerId], title: `${r.key} is done: ${clip(r.title, 120)}`, text: quiet ? 'The work your request became is done.' : clip(`${after.key}, the work your request became, is done: ${after.title}.`), once: `asked-done:${r.key}:${after.key}`, about: { key: r.key, workspaceId: r.workspaceId } }));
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

/** A public note on a request reaches the other side (VAN-3155): its asker's words go to its owner and holders, and a reply to the asker goes to them. A note for the team tells only the people it names. */
function replied({ def, after, data, actor, teams }: NoticeInput): Notice[] {
  if (data.type !== 'noted' || data.audience !== 'public' || rootOf(def) !== 'request' || !after.askerId) return [];
  const title = clip(after.title, 120);
  const files = data.files?.length ? ` ${data.files.length === 1 ? 'A file is' : `${data.files.length} files are`} with it.` : '';
  const text = clip(`${data.text}${files}`);
  if (actor.userId === after.askerId) return [{ kind: 'request', to: [...ownerPeople(after.owner, teams), ...after.holders], title: `The asker wrote on ${after.key}: ${title}`, text }];
  return [{ kind: 'request', to: [after.askerId], title: `${actor.label} replied on ${after.key}: ${title}`, text }];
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
  const mention = (note: string): void => {
    if (input.mentioned?.length) out.push({ kind: 'mention', to: input.mentioned, title: `${by} mentioned you on ${k}: ${title}`, text: clip(note) });
  };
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
      const told = replied(input);
      out.push(...told);
      const heard = new Set(told.flatMap((n) => n.to));
      const named = (input.mentioned ?? []).filter((u) => !heard.has(u));
      if (named.length) out.push({ kind: 'mention', to: named, title: `${by} mentioned you on ${k}: ${title}`, text: clip(data.text) });
      break;
    }
    case 'note-edited':
      mention(data.text);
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
      const said = [data.answer ?? data.picks?.join(', '), data.text, data.values ? valuesLine(q?.fields, data.values) : undefined, data.files?.length ? (data.files.length === 1 ? 'a picture is on it' : `${data.files.length} pictures are on it`) : undefined, data.verify ? `now check it yourself: ${data.verify}` : undefined].filter(Boolean).join(': ');
      out.push({ kind: 'answered', to: [...(q?.by ? [q.by] : []), ...after.holders, ...(after.claim ? [after.claim.userId] : []), ...after.watchers], title: data.answer === STEP_FOUND ? `The hub found a step done on ${k}: ${title}` : `${by} answered on ${k}: ${title}`, text: clip(data.answer === STEP_FOUND ? (data.text ?? STEP_FOUND) : said || 'The question on it is answered.') });
      if (data.text) mention(data.text);
      break;
    }
    case 'withdrawn': {
      // A withdrawal tells the people the question asked, so it leaves their Desk with a reason, and the item's holders.
      const q = before?.questions.find((x) => x.id === data.asked);
      out.push({ kind: 'answered', to: [...(q ? q.to.flatMap((o) => ownerPeople(o, teams)) : []), ...after.holders, ...(after.claim ? [after.claim.userId] : [])], title: `${by} withdrew the question on ${k}: ${title}`, text: clip(data.note) });
      break;
    }
    case 'moved': {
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
        else if (rootOf(def) !== 'proposal' && ((after.class !== 'not-started' && !stateOf(def, data.to)?.rest) || before?.class === 'done')) out.push({ kind: 'proof', to: [...ownerPeople(after.owner, teams), ...after.holders, ...after.watchers].filter((u) => !told.has(u)), title: reopened ? `${k} reopened: ${title}` : after.class === 'done' ? `${k} shipped: ${title}` : `${k} moved to ${into}: ${title}`, text: clip(`${reopened ? 'Some of its work is open again, so Vantage' : 'Vantage'} moved it from ${stateOf(def, data.from)?.text ?? data.from} to ${into}${proofOf ? `. Based on: ${proofOf[1]}` : ''}.`) });
        out.push(...waits);
      } else out.push(...waiting('moved it to', data.note));
      // One notice to a person: whoever a waiting move already told hears no second one.
      const heard = new Set(out.filter((n) => n.kind === 'waiting').flatMap((n) => n.to));
      out.push(...decided(input).flatMap((n) => (n.kind === 'waiting' ? (n.to.some((u) => !heard.has(u)) ? [{ ...n, to: n.to.filter((u) => !heard.has(u)) }] : []) : [n])));
      out.push(...finished(input));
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
