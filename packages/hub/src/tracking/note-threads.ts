/**
 * What an item's log says as threads (VAN-5017): each note and question
 * with what answers it, whether it still waits on someone, and what came of
 * it. One pure fold, read by the item's page, its public view, and the
 * notes an agent reads, so all of them agree. A note the hub or an agent
 * wrote to the agent at work is no thread for a person, once it is read and
 * nobody answered it: the history holds it.
 */
import type { Db } from '../db/db.ts';
import type { Audience, NoteFile } from './audience.ts';
import { noteText } from './note-sql.ts';
import { NEXT_ROUND, type EventData, type EventType, type Owner } from './state.ts';
import { RULE_SURFACE } from './rules.ts';
import { FIRST_WORDS, firstText } from '../writing/first-words.ts';

/** The events a thread is read from. */
export const TALK_EVENTS = ['noted', 'note-edited', 'note-retracted', 'note-audience', 'note-settled', 'note-reopened', 'asked', 'reworded', 'answered', 'withdrawn', 'moved', 'measured', 'attested', 'ran', 'claimed', 'run-started', 'attached'] as const satisfies readonly EventType[];

export interface TalkEvent {
  readonly position: number;
  readonly at: string;
  readonly actorId: string | null;
  readonly agentId?: string | null;
  readonly run?: string | null;
  /** The hub, a rule, or a connector wrote it, and no person and no agent. */
  readonly hub: boolean;
  readonly data: EventData;
  /** What its agent first wrote, where the hub said it again in plainer words. */
  readonly first?: string | undefined;
}

/** One thing said in a thread. */
export interface Saying {
  readonly event: TalkEvent;
  readonly text: string;
  readonly edited: boolean;
  readonly audience: Audience;
  readonly files: readonly NoteFile[];
  /** A reply that waits for a person's Send. */
  readonly draft?: true;
  /** The Send that brought it to whoever asked. */
  readonly sent?: TalkEvent;
}

/** Why a thread is open: a question with no answer, people it names who have not answered, an agent that has not read it, that it was opened again, or a draft reply nobody sent or threw away. */
export type Waits = { readonly on: 'answer'; readonly question: string; readonly to: readonly Owner[] } | { readonly on: 'people'; readonly ids: readonly string[] } | { readonly on: 'agent' } | { readonly on: 'again' } | { readonly on: 'send'; readonly note: number };

export interface Thread {
  /** The event that began it, by position: what an answer, a settling, and a link to it name. */
  readonly root: number;
  readonly ask: boolean;
  /** Its words from the first, oldest first: what began it, then each answer. */
  readonly said: readonly Saying[];
  /** What it waits on; absent when it waits on nobody. */
  readonly waits?: Waits;
  /** What came of it: the answer to its question, or the line that settled it. */
  readonly settled?: { readonly by: TalkEvent; readonly outcome?: string };
  /** How many earlier notes it stands in place of. */
  readonly replaced: number;
  /** When it was last written in, for its place in the list. */
  readonly last: string;
  /** What one agent left for the next, which no person answered and none was asked to: a page folds it. */
  readonly work?: true;
}

interface Open {
  root: number;
  ask: { id: string; to: readonly Owner[] } | undefined;
  said: Saying[];
  names: Set<string>;
  /** A note to the next run of an agent, which none has started since. */
  unread: boolean;
  settled: Thread['settled'];
  again: boolean;
  replaced: number;
  gone: boolean;
}

const saying = (event: TalkEvent, text: string): Saying => {
  const d = event.data;
  return { event, text, edited: false, audience: ((d.type === 'noted' || d.type === 'moved') && d.audience) || 'team', files: d.type === 'noted' || d.type === 'answered' ? (d.files ?? []) : [], ...((d.type === 'noted' || d.type === 'moved') && d.draft ? { draft: true as const } : {}) };
};

/** Words as they are compared, so an agent's report and its move to done, which say one thing twice, read once. */
const same = (s: string): string => s.replace(/\s+/g, ' ').trim().slice(0, 160).toLowerCase();

export interface TalkRead {
  /** The item is done or parked, so no agent is coming to read a note to its next run. */
  readonly ended?: boolean;
  /** For an agent: the notes the hub and other agents wrote to it, and what the hub's own moves said, are threads too. */
  readonly whole?: boolean;
}

/** What one agent told another, which nobody answered: their work, and no news to a person. */
const relayed = ({ said: [first, ...rest] }: Pick<Thread, 'said'>): boolean => !!first && !rest.length && first.event.data.type === 'noted' && !!first.event.data.to && !!first.event.agentId;

/** A note an agent left for whoever works the item next: no person is in its thread, and it names and asks none. */
const forWork = (t: Pick<Open, 'said' | 'names' | 'ask'>): boolean => {
  const root = t.said[0]!.event;
  return !t.ask && !t.names.size && root.data.type === 'noted' && !!root.agentId && !root.data.said && root.data.reader !== 'person' && t.said.every((s) => s.audience === 'team' && !s.draft && !s.sent && !!s.event.agentId);
};

/** The threads of an item's log, oldest first. */
export function threadsOf(events: readonly TalkEvent[], { ended = false, whole = false }: TalkRead = {}): Thread[] {
  const threads = new Map<number, Open>();
  /** Which thread each note is in now, by the note's position. */
  const at = new Map<number, number>();
  const asked = new Map<string, number>();
  const from = new Map<string, number>();
  /** Each run's report, by its words. */
  const reports = new Map<string, number>();
  const of = (note: number): Open | undefined => threads.get(at.get(note) ?? -1);
  const begin = (e: TalkEvent, text: string, ask?: Open['ask']): Open => {
    const t: Open = { root: e.position, ask, said: [saying(e, text)], names: new Set(e.data.type === 'noted' ? e.data.names : []), unread: e.data.type === 'noted' && e.data.to === NEXT_ROUND, settled: undefined, again: false, replaced: 0, gone: false };
    threads.set(e.position, t);
    at.set(e.position, e.position);
    return t;
  };
  const reword = (note: number, act: (s: Saying) => Saying): void => {
    const t = of(note);
    if (t) t.said = t.said.map((s) => (s.event.position === note ? act(s) : s));
  };
  for (const e of events) {
    const d = e.data;
    switch (d.type) {
      case 'noted': {
        if (e.hub && d.to && !whole) break;
        const root = d.re === undefined ? undefined : of(d.re);
        if (root) {
          root.said.push(saying(e, d.text));
          at.set(e.position, root.root);
          if (e.actorId) root.names.delete(e.actorId);
          for (const n of d.names ?? []) root.names.add(n);
          break;
        }
        const t = begin(e, d.text);
        const old = threads.get(at.get(d.replaces ?? (d.from ? (from.get(d.from) ?? -1) : -1)) ?? -1);
        if (d.from) from.set(d.from, e.position);
        if (!old || old === t) break;
        // It takes the earlier note's place: the answers to that one are answers to it.
        const answers = old.said.filter((s) => s.event.position !== old.root);
        t.said.push(...answers);
        t.replaced = old.replaced + 1;
        for (const [note, r] of at) if (r === old.root) at.set(note, t.root);
        threads.delete(old.root);
        break;
      }
      case 'moved':
      case 'measured':
      case 'attested': {
        const text = noteText(d);
        if ((e.hub && !whole && !(d.type === 'moved' && d.draft)) || !text) break;
        // A report and the move that carries the same words are one: the move is the note, which its people may change.
        const twin = reports.get(same(text));
        if (twin !== undefined) threads.delete(twin);
        begin(e, text);
        break;
      }
      case 'ran': {
        const text = d.run.summary;
        if (e.hub || !text || [...threads.values()].some((t) => t.said.some((s) => same(s.text) === same(text)))) break;
        begin(e, text);
        reports.set(same(text), e.position);
        break;
      }
      case 'note-edited':
        reword(d.note, (s) => ({ ...s, text: d.text, edited: true, ...(d.files ? { files: d.files } : {}) }));
        for (const n of d.names ?? []) of(d.note)?.names.add(n);
        break;
      case 'note-audience':
        reword(d.note, ({ draft, ...s }) => ({ ...s, audience: d.audience, ...(draft && d.audience === 'public' ? { sent: e } : draft ? { draft } : {}) }));
        break;
      case 'note-retracted': {
        const t = of(d.note);
        if (!t) break;
        t.said = t.said.filter((s) => s.event.position !== d.note);
        if (d.note === t.root) t.names.clear(), (t.unread = false);
        break;
      }
      case 'asked':
        // The draft an approver is asked about says itself whom it waits for.
        if (d.approval?.draft !== undefined) break;
        begin(e, d.text, { id: d.id, to: d.to });
        asked.set(d.id, e.position);
        break;
      case 'reworded': {
        const root = asked.get(d.asked);
        if (root !== undefined) reword(root, (s) => ({ ...s, text: d.text }));
        break;
      }
      case 'answered': {
        const t = threads.get(asked.get(d.asked) ?? -1);
        if (!t) break;
        t.said.push(saying(e, d.text ?? ''));
        t.settled = { by: e };
        break;
      }
      case 'withdrawn': {
        // A question taken back is history, unless people talked under it.
        const t = threads.get(asked.get(d.asked) ?? -1);
        if (!t) break;
        t.ask = undefined;
        if (t.said.length < 2) t.gone = true;
        break;
      }
      case 'note-settled': {
        const t = of(d.note);
        if (t) (t.settled = { by: e, ...(d.outcome ? { outcome: d.outcome } : {}) }), (t.again = false);
        break;
      }
      case 'note-reopened': {
        const t = of(d.note);
        if (t) (t.settled = undefined), (t.again = true);
        break;
      }
      // A file that came by mail with a note is read after the note's words, and is the note's all the same.
      case 'attached':
        if (d.note !== undefined) reword(d.note, (s) => ({ ...s, files: [...s.files, { id: d.fileId, name: d.name }] }));
        break;
      case 'claimed':
      case 'run-started':
        for (const t of threads.values()) t.unread = false;
        break;
      default:
        break;
    }
  }
  return [...threads.values()]
    .filter((t) => !t.gone && t.said.length > 0)
    .sort((a, b) => a.root - b.root)
    .map((t): Thread => {
      const answered = t.ask && t.said.some((s) => s.event.data.type === 'answered');
      const names = [...t.names];
      const draft = t.said.find((s) => s.draft);
      const waits: Waits | undefined = draft ? { on: 'send', note: draft.event.position } : t.settled ? undefined : t.ask && !answered ? { on: 'answer', question: t.ask.id, to: t.ask.to } : t.again ? { on: 'again' } : names.length ? { on: 'people', ids: names } : t.unread && !ended ? { on: 'agent' } : undefined;
      const last = t.settled?.by ?? t.said.at(-1)!.event;
      return { root: t.root, ask: t.ask !== undefined, said: t.said, ...(waits ? { waits } : {}), ...(t.settled ? { settled: t.settled } : {}), replaced: t.replaced, last: last.at, ...(forWork(t) ? { work: true as const } : {}) };
    })
    .filter((t) => whole || !!t.waits || !!t.settled || !relayed(t));
}

/** Where a thread stands: it waits on someone, something came of it, it only informs, or it is one agent's word to the next. */
export const groupOf = (t: Pick<Thread, 'waits' | 'settled' | 'work'>): 'open' | 'settled' | 'notes' | 'work' => (t.work ? 'work' : t.waits ? 'open' : t.settled ? 'settled' : 'notes');

/** Threads as every reader lists them: what waits first, then what was settled, then the rest, each newest first. */
export function inOrder<T extends Pick<Thread, 'waits' | 'settled' | 'work' | 'last' | 'root'>>(threads: readonly T[]): T[] {
  const rank = { open: 0, settled: 1, notes: 2, work: 3 };
  return [...threads].sort((a, b) => rank[groupOf(a)] - rank[groupOf(b)] || b.last.localeCompare(a.last) || b.root - a.root);
}

/** The most events a page reads threads from; an item with more starts at the newest of them. */
const TALK_MAX = 3000;

/** An item's talk, oldest first, from its log. */
export async function talkOf(db: Db, itemId: string): Promise<TalkEvent[]> {
  const rows = await db.query<{ position: string; at: Date; actor_id: string | null; actor_kind: string; agent_id: string | null; run: string | null; surface: string | null; data: EventData; was: Record<string, string> | null }>(
    `select e.*, ${FIRST_WORDS} as was from (select position, at, actor_id, actor_kind, agent_id, run, surface, data, org_id, idempotency_key from item_events e where item_id = $1 and type = any($2::text[]) and (type not in ('moved', 'measured', 'attached') or data ? 'note') order by position desc limit ${TALK_MAX}) e order by position`,
    [itemId, [...TALK_EVENTS]],
  );
  return rows.map((r) => ({ position: Number(r.position), at: new Date(r.at).toISOString(), actorId: r.actor_id, agentId: r.agent_id, run: r.run, hub: isHub(r), data: r.data, first: firstText(r.was) }));
}

/** Whether the hub wrote it, and no person and no agent: its own act, a rule's, or a connector's. */
export const isHub = (r: { readonly actor_id: string | null; readonly agent_id?: string | null; readonly surface: string | null }): boolean => (!r.actor_id && !r.agent_id) || r.surface?.startsWith(RULE_SURFACE) === true || r.actor_id?.startsWith('connector:') === true;
