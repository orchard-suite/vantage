/**
 * An item's notes and history as its page draws them (VAN-5017), from the
 * log its timeline already read, so a page of a usual item asks the
 * database nothing more for them. An item with a longer log than a page
 * folds reads its talk and its agents' turns on their own, so no note and
 * no question of a busy item is ever out of sight.
 */
import { isAsker } from '../tracking/asker-shape.ts';
import type { KeyLinks } from '@vantage/model';
import { keysIn } from '@vantage/model';
import type { AppContext } from '../context.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { agentShort } from '../auth/agent-shown.ts';
import { agentsShown, type AgentRef } from '../auth/agents-shown.ts';
import { MENTION_TOKEN } from '../comments.ts';
import type { Found } from '../tracking/access.ts';
import { trackerName } from '../tracking/mirrored.ts';
import { mayChangeNote } from '../tracking/note-fix.ts';
import { noteAnchor } from '../tracking/note-events.ts';
import { mailStates, type MailState } from '../tracking/note-mail.ts';
import { isEnded, publicTalk } from '../tracking/note-pages.ts';
import { inOrder, isHub, talkOf, threadsOf, type Saying, type TalkEvent, type Thread } from '../tracking/note-threads.ts';
import { ownerKey, ownerLabels } from '../tracking/owner.ts';
import { people } from '../tracking/read.ts';
import { isRequest } from '../tracking/risk.ts';
import { publicActors, readerOfPublic } from '../tracking/public-view.ts';
import { replyApproval, replyWaits } from '../tracking/reply-approvals.ts';
import type { PublicLog } from '../tracking/public-log.ts';
import type { EventData, Owner } from '../tracking/state.ts';
import { keysOf } from './decisions-page.ts';
import type { FileLookup } from './item-files.ts';
import { historyModel, type StateText } from './item-history-model.ts';
import { appNames, type LogRow, type Timeline, type TimelineEntry } from './item-timeline.ts';
import { turnsOf, type AgentTurns, type TurnEvent } from './item-turns.ts';
import { nameOf, requestNames } from './people.ts';
import { firstText } from '../writing/first-words.ts';
import { namedWords, noteRow, notesSay, shortName, type NotesModel, type NoteWrite, type NoteWriter, type Talked, type Word } from './notes-model.ts';

/** An item's talk, read and named, before the keys in its words are looked up. */
export interface ItemTalk {
  readonly threads: readonly Talked[];
  readonly entries: readonly TimelineEntry[];
  readonly older: number;
  readonly turns?: AgentTurns;
  /** The keys its notes and its history name, for one look at what each is. */
  readonly keys: readonly string[];
  /** The events its notes hold, by their place in the log. */
  readonly said: ReadonlySet<number>;
}

/** Who a request's answer from the help pages is from, whoever's agent the job runs as. */
const VANTAGE: NoteWriter = { by: 'help', who: 'Vantage', name: 'Vantage' };

/** How a reader names who wrote an event, and what they may change. */
interface Reading {
  readonly writer: (e: TalkEvent) => NoteWriter;
  readonly mine: (e: TalkEvent) => boolean;
  readonly may: (e: TalkEvent) => boolean;
  readonly waits: (t: Thread) => Talked['waits'];
  /** The label of each person a note's words name, by the token it holds. */
  readonly labels: ReadonlyMap<string, string>;
  /** A note says who reads it. */
  readonly request: boolean;
  /** Where each mail of a note stands, by its id. */
  readonly mails: ReadonlyMap<string, MailState>;
  /** What a draft reply waits for before a person may send it, by its note. */
  readonly held: ReadonlyMap<number, string>;
  /** The reader may send a draft. */
  readonly sends: boolean;
  /** Said in person by one who asked for the request. */
  readonly asker: (e: TalkEvent) => boolean;
}

/** The kinds of event whose words their writer may change. */
const CHANGES: ReadonlySet<EventData['type']> = new Set(['noted', 'moved', 'measured', 'attested']);

const listOf = (names: readonly string[]): string => (names.length < 2 ? (names[0] ?? 'someone') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);

/** Someone outside a request: the name the hub has for their address, else the whole of it, which tells a vendor from a person here. */
const outsideName = (address: string): string => requestNames()?.get(address) ?? address;

function wordOf(s: Saying, r: Reading): Word {
  const { event: e } = s;
  const d = e.data;
  const { text, names } = namedWords(s.text, r.labels);
  const chose = d.type === 'answered' ? (d.answer ?? d.picks?.join(', ')) : undefined;
  return {
    id: String(e.position),
    at: s.sent?.at ?? (d.type === 'noted' && d.said ? d.said.at : e.at),
    writer: r.writer(e),
    mine: r.mine(e),
    text: `${text}${d.type === 'noted' && d.from ? `\n\nFrom ${d.from}` : ''}`,
    ...(names.length ? { names } : {}),
    ...(d.type === 'answered' ? { answer: chose ? { chose } : {} } : {}),
    ...(s.edited ? { edited: true } : {}),
    ...(e.first && !s.edited ? { first: e.first } : {}),
    ...(CHANGES.has(d.type) && !s.draft && r.may(e) ? { edit: text } : {}),
    ...(r.request && (d.type === 'noted' || d.type === 'moved') ? { audience: s.audience, ...(s.audience === 'public' && r.asker(e) ? { asker: true as const } : {}) } : {}),
    ...(s.draft ? { draft: { words: s.text, edit: { text, ...(names.length ? { names } : {}) }, ...(r.held.has(e.position) ? { waits: r.held.get(e.position)! } : {}), may: r.sends } } : {}),
    ...(s.sent ? { sentBy: r.writer(s.sent) } : {}),
    ...(s.files.length ? { files: s.files } : {}),
    ...(d.type === 'noted' && d.sent ? { mailed: d.sent.map((m) => ({ who: outsideName(m.to), state: r.mails.get(m.mail) ?? 'sent' })) } : {}),
    ...(d.type === 'noted' && d.outside ? { outside: true as const } : {}),
  };
}

/** The addresses a thread goes to by mail, each once. */
function mailTo(t: Thread): Pick<Talked, 'mailTo'> {
  const to = [...new Set(t.said.flatMap((s) => (s.event.data.type === 'noted' ? (s.event.data.sent ?? []).map((m) => m.to) : [])))];
  return to.length ? { mailTo: to } : {};
}

const talked = (t: Thread, r: Reading): Talked => {
  const waits = t.waits ? r.waits(t) : undefined;
  return {
    id: String(t.root),
    anchor: noteAnchor(t.root),
    ask: t.ask,
    ...(t.work ? { work: true as const } : {}),
    said: t.said.map((s) => wordOf(s, r)),
    ...mailTo(t),
    ...(waits ? { waits } : {}),
    ...(t.settled ? { settled: { by: r.writer(t.settled.by), at: t.settled.by.at, mine: r.mine(t.settled.by), ...(t.settled.outcome ? { outcome: t.settled.outcome } : {}) } } : {}),
    ...(t.replaced ? { replaced: t.replaced } : {}),
  };
};

/** What an open thread that asks nobody by name waits on: the last word someone else said in it, or that none did. */
const unanswered = (t: Thread, r: Reading): Talked['waits'] => {
  const last = t.said.at(-1)!;
  return t.said.length > 1 ? { says: `${shortName(r.writer(last.event))} replied`, you: false } : { says: 'Nobody has answered it', you: true };
};

const tokensIn = (threads: readonly Thread[]): string[] => [...new Set(threads.flatMap((t) => t.said.flatMap((s) => [...s.text.matchAll(MENTION_TOKEN)].map((m) => m[1]!))))];

function finish(threads: readonly Thread[], r: Reading, t: Pick<ItemTalk, 'entries' | 'older' | 'turns'>): ItemTalk {
  const rows = inOrder(threads).map((x) => talked(x, r));
  const said = new Set(threads.flatMap((x) => [...x.said.map((s) => s.event.position), ...(x.settled ? [x.settled.by.position] : [])]));
  const words = [...rows.flatMap((x) => x.said.map((w) => w.text)), ...t.entries.flatMap((e) => (e.text && !(e.position !== undefined && said.has(e.position)) ? [e.text] : []))];
  return { threads: rows, ...t, said, keys: [...keysOf(...words), ...keysIn(...rows.flatMap((x) => (x.settled?.outcome ? [x.settled.outcome] : [])), ...t.entries.flatMap((e) => [e.what, ...e.changes.map((c) => c.to ?? ''), ...(e.proof ?? [])]))] };
}

/** The claims and releases among an item's events. */
const turnEvents = (rows: readonly Pick<LogRow, 'at' | 'actor_id' | 'agent_id' | 'run' | 'data'>[]): TurnEvent[] => rows.flatMap((r) => (r.data.type === 'claimed' || r.data.type === 'released' ? [{ at: new Date(r.at).toISOString(), actorId: r.actor_id, agentId: r.agent_id, run: r.run, data: r.data }] : []));

/** The claims and releases of an item whose log is longer than its page folds, oldest first. */
const claimsOf = async (ctx: AppContext, itemId: string): Promise<TurnEvent[]> => turnEvents(await ctx.dbRead.query<Pick<LogRow, 'at' | 'actor_id' | 'agent_id' | 'run' | 'data'>>("select at, actor_id, agent_id, run, data from item_events where item_id = $1 and type in ('claimed', 'released') order by position", [itemId]));

/** What each draft reply waits for before a person may send it, by its note. */
async function heldDrafts(ctx: AppContext, f: Found, threads: readonly Thread[]): Promise<ReadonlyMap<number, string>> {
  const drafts = threads.flatMap((t) => t.said.filter((s) => s.draft));
  const says = await Promise.all(drafts.map(async (s) => [s.event.position, replyWaits(await replyApproval(ctx.dbRead, f.kind.definition, f.item, { note: s.event.position, text: s.text, files: s.files }))] as const));
  return new Map(says.flatMap(([note, line]) => (line ? [[note, line] as const] : [])));
}

/** An item's notes for a reader of the whole of it, from the timeline its page read. */
export async function itemTalk(ctx: AppContext, p: Principal, f: Found, tl: Timeline): Promise<ItemTalk> {
  const whole = tl.older === 0;
  const refOf = (e: Pick<TurnEvent, 'agentId' | 'run' | 'actorId'>): AgentRef => ({ agent: e.agentId, run: e.run, user: e.actorId });
  const [events, turned] = whole ? [tl.rows.map((r): TalkEvent => ({ position: Number(r.position), at: new Date(r.at).toISOString(), actorId: r.actor_id, agentId: r.agent_id, run: r.run, hub: isHub(r), data: r.data, first: firstText(r.was) })), turnEvents(tl.rows)] : await Promise.all([talkOf(ctx.dbRead, f.item.id), claimsOf(ctx, f.item.id)]);
  const threads = threadsOf(events, { ended: isEnded(f) });
  const said = threads.flatMap((t) => [...t.said.flatMap((s) => [s.event, ...(s.sent ? [s.sent] : [])]), ...(t.settled ? [t.settled.by] : [])]);
  const asked = threads.flatMap((t): readonly Owner[] => (t.waits?.on === 'answer' ? t.waits.to : []));
  const ids = [...said.map((e) => e.actorId), ...said.map((e) => (e.data.type === 'noted' ? (e.data.said?.by ?? null) : null)), ...threads.flatMap((t) => (t.waits?.on === 'people' ? t.waits.ids : []))].filter((id): id is string => !!id && !tl.names.has(id));
  const tokens = tokensIn(threads).filter((x) => !tl.names.has(x) && !x.includes('@'));
  const last = turned.findLast((e) => e.agentId && e.data.type === 'claimed');
  const change = !f.locked && !f.managed && !f.bundled;
  const sends = change && f.caller.role === 'author' && !f.caller.stakes && !isAgent(p);
  const [more, apps, owners, shown, mayAll, mails, held] = await Promise.all([
    ids.length || tokens.length ? people(ctx, [...ids, ...tokens]) : new Map<string, string>(),
    appNames(ctx, f.item.orgId, ids),
    asked.length ? ownerLabels(ctx.dbRead, asked) : new Map<string, string>(),
    whole ? tl.agents : agentsShown(ctx.dbRead, f.item.orgId, [...said, ...(last ? [last] : [])].filter((e) => e.agentId).map(refOf)),
    change && threads.length ? mayChangeNote(ctx.dbRead, p, f, { actorId: null }) : false,
    mailStates(ctx.dbRead, said.flatMap((e) => (e.data.type === 'noted' ? (e.data.sent ?? []).map((m) => m.mail) : []))),
    heldDrafts(ctx, f, threads),
  ]);
  const names = new Map([...tl.names, ...more, ...apps]);
  const person = (id: string): NoteWriter => ({ by: 'person', who: names.get(id) ?? 'a person', name: id === p.userId ? 'You' : nameOf(names.get(id) ?? 'A person') });
  const writer = (e: TalkEvent): NoteWriter => {
    const from = e.data.type === 'noted' ? e.data.said : undefined;
    const tracker = tl.tracker ?? 'its tracker';
    if (e.data.type === 'noted' && e.data.answer) return VANTAGE;
    if (e.data.type === 'noted' && e.data.outside) return { by: 'person', who: e.data.outside, name: e.actorId === p.userId ? 'You' : outsideName(e.data.outside) };
    if (from) return { by: 'tracker', who: tracker, name: from.by === p.userId ? 'You' : from.by ? nameOf(names.get(from.by) ?? from.name) : from.name, from: trackerName(tracker) };
    if (e.agentId) {
      const a = shown(refOf(e));
      return { by: 'agent', who: a.label, name: agentShort(a), shown: a };
    }
    if (!e.hub && e.actorId) return person(e.actorId);
    return { by: e.actorId && !e.actorId.startsWith('connector:') ? 'rule' : 'proof', who: 'Vantage', name: 'Vantage' };
  };
  const mine = (e: TalkEvent): boolean => (e.data.type === 'noted' && e.data.said ? e.data.said.by : e.agentId ? null : e.actorId) === p.userId;
  const reading: Reading = {
    writer,
    mine,
    may: (e) => change && (mayAll || e.actorId === p.userId || mine(e)),
    waits: (t) => {
      const w = t.waits!;
      if (w.on === 'send') return { you: sends && !held.has(w.note), says: `Draft reply. ${held.get(w.note) ?? 'It goes out when someone presses Send.'}` };
      if (w.on === 'answer') {
        const you = w.to.some((o) => (o.kind === 'user' ? o.id === p.userId : p.teamIds.includes(o.id)));
        return { you, says: you ? 'Waits on you, on the card above' : `Waits on ${listOf(w.to.map((o) => nameOf(owners.get(ownerKey(o)) ?? 'someone')))}` };
      }
      if (w.on === 'people') {
        const namer = t.said.findLast((s) => s.event.actorId !== p.userId || s.event.agentId);
        if (w.ids.includes(p.userId)) return { you: true, says: namer ? `Waits on you: ${shortName(writer(namer.event))} named you` : 'Waits on you' };
        return { you: false, says: `Waits on ${listOf(w.ids.map((id) => nameOf(names.get(id) ?? 'a person')))}` };
      }
      if (w.on === 'agent') return { you: false, says: `${last ? agentShort(shown(refOf(last))).replace(/^An agent$/, 'The agent') : 'The agent'} has not read it yet. It reads it when it starts next` };
      return unanswered(t, reading);
    },
    labels: names,
    request: isRequest(f.kind.definition),
    mails,
    held,
    sends,
    asker: (e) => !e.agentId && isAsker(f.item, e.actorId),
  };
  const turns = turnsOf(turned, !!f.item.claim);
  return finish(threads, reading, { entries: tl.entries, older: tl.older, ...(turns ? { turns } : {}) });
}

/** A public reader's notes, from the item's public stream: an asker is named to themselves alone, and an agent is an agent. */
export async function publicTalkOf(ctx: AppContext, p: Principal, f: Found, stream: PublicLog, entries: readonly TimelineEntry[]): Promise<ItemTalk> {
  const threads = threadsOf(publicTalk(stream.events), { ended: isEnded(f) });
  const who = await publicActors(ctx, f.item, stream.events, readerOfPublic(f));
  const by = new Map(stream.events.map((e) => [e.position, e]));
  const change = !f.locked && !f.managed && !f.bundled;
  const mine = (e: TalkEvent): boolean => e.actorId === p.userId && !by.get(e.position)?.agent;
  const labels = new Map(await people(ctx, tokensIn(threads).filter((x) => !x.includes('@'))));
  const writer = (e: TalkEvent): NoteWriter => {
    const x = by.get(e.position)!;
    if (x.data.type === 'noted' && x.data.answer && x.actorId === null) return VANTAGE;
    if (x.agent) return { by: 'agent', who: 'An agent', name: 'An agent', shown: { label: 'An agent' } };
    const name = who(x);
    if (name === null) return { by: 'proof', who: 'Vantage', name: 'Vantage' };
    return { by: 'person', who: name, name: mine(e) ? 'You' : nameOf(name) };
  };
  const reading: Reading = {
    writer,
    mine,
    may: (e) => change && e.actorId === p.userId,
    // The stream shows a question to whom it asks, and a name to whoever it is.
    waits: (t) => (t.waits!.on === 'answer' ? { you: true, says: 'Waits on you, on the card above' } : t.waits!.on === 'people' ? { you: true, says: 'Waits on you' } : unanswered(t, reading)),
    labels,
    request: false,
    mails: new Map(),
    held: new Map(),
    sends: false,
    asker: () => false,
  };
  return finish(threads, reading, { entries, older: 0 });
}

/** The section an item's page draws: its notes, its agents' turns, and its history. */
export function itemNotesModel(talk: ItemTalk, api: string, keys: KeyLinks, { me, states, write, since, attached }: { readonly me?: string | undefined; readonly states?: StateText; readonly write?: NoteWrite | undefined; readonly since?: string | undefined; /** The item's files, which its notes may draw. */ readonly attached?: FileLookup }): NotesModel {
  const rows = talk.threads.map((t) => noteRow(t, keys, attached));
  const says = notesSay(rows);
  return {
    port: 'item',
    api,
    rows,
    ...(says ? { says } : {}),
    ...(write ? { write } : {}),
    ...(since ? { since } : {}),
    ...(talk.turns ? { turns: talk.turns } : {}),
    history: historyModel(talk.entries, talk.older, keys, { me, ...(states ? { states } : {}), said: talk.said }),
  };
}
