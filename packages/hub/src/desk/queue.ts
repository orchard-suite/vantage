/**
 * The Desk's queue (VAN-5017): the reader's move, every open thing whose
 * mover is them (ORC-4026 point 6), grouped by what they must do, in the
 * order that unblocks the most (VAN-5024).
 * Approve: approvals from other systems and connectors and publications that
 * wait for an admin (VAN-2028) first, then proposals and moves that wait on
 * their yes. Answer: questions agents and people asked them, on
 * items and in comments. Do: steps only they can do, each a card of the work it blocks (VAN-3188), and their own tasks
 * (VAN-3139), each finished with Done. Decide: proposed records they rule on and conflicts
 * between records they settle. Check (shown as Review): what
 * Vantage noticed (insights), work nobody reported done, work marked done
 * that nothing shows works yet, runs that stopped before they finished, old
 * links in records, and what is due. Start, before it: what came free, then
 * what nobody holds or was handed, which moves only when the reader starts
 * it or hands it to their agents.
 * Inside a lane, work in flight comes before new work (order.ts), then the
 * row that moves the most work: its weight (weight.ts), then the nearest
 * milestone, then the longest wait.
 * The queue keeps nothing of its own: it is one pure fold over what the hub
 * already answers (their own work, the mentions, the facts), so a row is always a
 * real thing and leaves the queue when the thing stops waiting.
 */
import type { AgentShown } from '../auth/agent-shown.ts';
import type { Mine, Unasked } from '../tracking/mine.ts';
import type { Row } from '../tracking/read.ts';
import type { MentionItem } from '../mentions.ts';
import type { WaitingRecord } from '../decisions/rule.ts';
import type { WaitingConflict } from '../conflicts/waiting.ts';
import type { Approval } from '../catalog/ask.ts';
import { plainText } from '../decisions/lead.ts';
import { gateHref, gateId, isRelease, type Gate } from './gates.ts';
import { NO_WEIGHT, type Weight } from './weight.ts';
import { byAge, byWeight } from './order.ts';
import { isAsk, LANES, LANE_WORD, ageOf, type Lane } from './words.ts';
import { askLabels, packHref } from '../tracking/checkpoint-read.ts';
import type { ProposalAsk } from '../tracking/proposal.ts';
import { reviewLine, type ReviewCard } from '../review/contract.ts';
import { startedText, YOUR_TURN, type Started, waitOnIt } from '../web/go-words.ts';
import type { RequestSet } from '../tracking/request-set-shape.ts';

export { LANES, LANE_WORD, ageOf, type Lane } from './words.ts';

/** What a row is, which picks the stage that draws it. */
export type RowForm = 'record' | 'batch' | 'conflict' | 'proposal' | 'insight' | 'move' | 'task' | 'approval' | 'gate' | 'question' | 'mention' | 'orphan' | 'freed' | 'stopped' | 'due' | 'unasked' | 'review';

/** Who wants the reader's act: a person, an agent, another system, or the hub itself. */
export type Asker = { readonly kind: 'person'; readonly name: string } | { readonly kind: 'agent'; readonly name: string; /** How a page draws it, where what asks says its run. */ readonly shown?: AgentShown; readonly live: boolean } | { readonly kind: 'system'; readonly name: string } | { readonly kind: 'hub' };

export interface DeskRow {
  /** `<form group>:<ref>`, the row's address on the Desk: `/?open=<id>`. */
  readonly id: string;
  readonly lane: Lane;
  readonly form: RowForm;
  /** The key the row's chip shows: an item's or record's key, `Conflict 3`, or a system's name. */
  readonly key: string;
  /** Where the key chip links. */
  readonly keyHref: string;
  /** A second key, for a conflict's other record. */
  readonly also?: { readonly key: string; readonly href: string };
  /** What it asks, as a sentence. */
  readonly title: string;
  /** What kind of ask, in two or three words. */
  readonly what: string;
  readonly who: Asker;
  /** For an item someone other than the reader filed: who did, by their address (VAN-5039). */
  readonly from?: string;
  /** A line under the asker: where it sits, or what it waits on. */
  readonly where: string;
  /** The space it sits in, by name, when it sits in one. */
  readonly space?: string;
  /** When it began to wait, as an ISO instant or a day. */
  readonly at: string;
  /** Its own page, for Enter and Open. */
  readonly href: string;
  /** A mention that asks the reader nothing: listed only under the mentions filter. */
  readonly plain?: true;
  /** How much work acting on it moves (VAN-5024). */
  readonly weight: Weight;
  /** For a question an agent asked: whether that agent still holds the item with a live run, or let go. */
  readonly agent?: 'working' | 'stopped';
  /** For a question: its first words, so the row says what is stuck. */
  readonly asks?: string;
  /** For a question: the ask in a few words, and the choices it offers, by label. */
  readonly head?: string;
  readonly labels?: readonly string[];
  /** For a sprint: its days, and how much of it shipped. */
  readonly plan?: PlanFacts;
  /** For an item: its state's class, which tells work under way from work not started (order.ts). */
  readonly class?: Row['class'];
  /** For a row that stands for several findings: the others, by key, so an act on the batch reaches every one. */
  readonly more?: readonly string[];
  /** For a batch of records: each record's key, so the card rules every one as itself. */
  readonly records?: readonly string[];
  /** For a ruling: the work it holds until it is ruled, by key, which lifts it above every approval (VAN-0025). */
  readonly holds?: readonly string[];
  /** How much it asks of the reader, when the hub can tell: one press, a pick, or a decision to think through. */
  readonly effort?: Effort;
  /** For started work: who started it and whose move it is, in a line. */
  readonly started?: string;
  /** For shipped work nobody closed: the reader can close it with a note alone, so its batch may. */
  readonly closes?: true;
  /** What stays stuck until the reader acts, in one line; a row that says so leads its lane. */
  readonly holdsUp?: string;
  /** For a request an agent read with others that share its need: the set they are in, which one card decides (stack.ts). */
  readonly set?: RequestSet;
}

/** How much a row asks: one press (an approval), a pick between choices, or thought (a ruling). */
export interface Effort {
  readonly kind: 'press' | 'pick' | 'thought';
  /** What the act does or offers, as `adds 2 items` or `3 choices`; none when the row's own detail says it. */
  readonly detail?: string;
}

/** A row before it is weighed. */
type Bare = Omit<DeskRow, 'weight'>;

/** Who asked an item's newest question, and whether the run that holds the item still works. */
export interface Question {
  readonly text: string;
  readonly by: Asker;
  /** Whether a run still holds the item: the agent waits with it, rather than having let go. */
  readonly working: boolean;
  /** It is a step the reader does, not words they say (VAN-3188). */
  readonly step?: true;
  /** How many choices it offers; none when it asks for the reader's own words. */
  readonly choices?: number;
  /** The ask in a few words: the header it was asked with, or a step's title. */
  readonly head?: string;
  /** The choices it offers, by label. */
  readonly labels?: readonly string[];
}

/** A sprint that waits on the reader, to run it or to review it: its days, and how much of it shipped. */
export interface PlanFacts {
  readonly start?: string;
  readonly end?: string;
  readonly items: number;
  readonly shipped: number;
  /** Set while its review waits (VAN-3211). */
  readonly review?: ReviewCard;
}

export interface DeskInput {
  readonly mine: Mine;
  /** The reader as an item names who filed it, so what they filed never reads as from someone. Undefined for a fold nobody reads. */
  readonly me: string | undefined;
  /** Keys among the items that wait on the reader whose kind is a proposal (VAN-3028). */
  readonly proposals: ReadonlySet<string>;
  /** What each proposal asks of its approver, by key, for those whose block parses. */
  readonly proposalAsks?: ReadonlyMap<string, ProposalAsk>;
  /** Keys among the items that wait on the reader whose kind is an insight (VAN-3032). */
  readonly insights: ReadonlySet<string>;
  /** Keys among the items that wait on the reader whose kind is a task: a thing they do (VAN-3139). */
  readonly tasks?: ReadonlySet<string>;
  /** Keys among the reader's stopped items that a person started (VAN-3211): the check starts each again or asks on it, so a stop is no second card. */
  readonly carried?: ReadonlySet<string>;
  /** The items among these a person started, by key: who did, and whose move it is (VAN-3211). */
  readonly started?: ReadonlyMap<string, Started>;
  /** Mentions the reader has not answered: open, recent, and with no reply of theirs. */
  readonly mentions: readonly MentionItem[];
  /** Items the reader owns that a release carried and nobody reported done. */
  readonly orphan: readonly Row[];
  /** Keys among those the reader can close with a note alone (closes.ts). */
  readonly closes?: ReadonlySet<string>;
  /** Items the reader owns that are free to start: everything they waited on is done (VAN-0007). */
  readonly freed: readonly Row[];
  /** A space's name for its slug. */
  readonly names: (slug: string) => string;
  /** Each row's weight: an item's by its key, a record's by its id (weight.ts). */
  readonly weights?: ReadonlyMap<string, Weight>;
  /** The newest question on each item that waits on the reader's answer, by its key. */
  readonly questions?: ReadonlyMap<string, Question>;
  /** When each item that waits on the reader began to, by its key: when its open question was asked, else when it came to the state it waits in. */
  readonly since?: ReadonlyMap<string, string>;
  /** The sprints among what waits on the reader, by key. */
  readonly plans?: ReadonlyMap<string, PlanFacts>;
  /** What waits for the reader's yes as an admin: connectors, publications, and new versions of agents and tools. */
  readonly gates?: readonly Gate[];
  /** The work each ruling of the reader's holds, by key (VAN-0025), keyed by a record's citation or `conflict:<n>`. */
  readonly holds?: ReadonlyMap<string, readonly string[]>;
  /** The set each waiting request was suggested in, by its key (VAN-3155). */
  readonly sets?: ReadonlyMap<string, RequestSet>;
}

export interface Desk {
  /** The reader's move: every row to act on, by lane in the order of what they must do; plain mentions are left out. */
  readonly rows: readonly DeskRow[];
  /** Mentions that ask nothing, for the mentions filter. */
  readonly mentioned: readonly DeskRow[];
  /** Each lane's rows; `all` counts every ask (approve, answer, do, decide), those past a list's page too, never what to start or upkeep (`check`). */
  readonly counts: Readonly<Record<Lane | 'all', number>>;
  /** Rows that wait but were not read, past each list's page. */
  readonly more: number;
}

const itemHref = (r: Pick<Row, 'workspace' | 'key'>): string => `/w/${encodeURIComponent(r.workspace)}/work/${encodeURIComponent(r.key)}`;

/** Who works or holds an item: its agent, else its first holder, else the hub; an item nobody is on is from who filed it (fromOf). */
function itemAsker(r: Row): Asker {
  if (r.agent) return { kind: 'agent', name: r.agent, ...(r.agentShown ? { shown: r.agentShown } : {}), live: !!r.beats };
  const h = r.holders[0];
  return h ? { kind: 'person', name: h } : { kind: 'hub' };
}

/** Rows whose line says who wants the reader's act, so an item nobody is on names who filed it there. */
const ASKING: ReadonlySet<RowForm> = new Set(['move', 'task', 'question', 'proposal']);

/** Who filed a row's item, when that is a person other than the reader (VAN-5039): the hub never stands in for them. */
function fromOf(r: Bare, askers: ReadonlyMap<string, string>): Partial<Pick<DeskRow, 'from' | 'who'>> {
  const from = ITEM_FORMS.has(r.form) && r.form !== 'review' ? askers.get(r.key) : undefined;
  return from ? { from, ...(r.who.kind === 'hub' && ASKING.has(r.form) ? { who: { kind: 'person', name: from } } : {}) } : {};
}

/** A mention asks the reader something when its words ask a question. */
export const asksSomething = (text: string): boolean => text.includes('?');

function recordRow(r: WaitingRecord, names: DeskInput['names']): Bare {
  const what = r.revision?.clash ? 'clash' : r.revision ? 'revision' : r.promotion ? 'move' : 'proposed record';
  return { id: `record:${r.ref}`, lane: 'decide', form: 'record', key: r.ref, keyHref: r.url, title: r.lead || r.title, what, who: r.by && what !== 'clash' ? { kind: 'person', name: r.by } : { kind: 'hub' }, where: names(r.workspace), space: names(r.workspace), at: r.updated, href: r.url };
}

/** A batch's address on the Desk: its registry and its name. */
export const batchId = (registry: string, batch: string): string => `batch:${registry}:${batch}`;

/** The registry and name a batch row's id holds. */
export function batchOf(id: string): { readonly registry: string; readonly batch: string } | null {
  const m = /^batch:([^:]+):(.+)$/s.exec(id);
  return m ? { registry: m[1]!, batch: m[2]! } : null;
}

/**
 * The records that wait on the reader as rows: records drafted in one batch,
 * in one registry, are one row that names them all, ruled on one card; a
 * record drafted alone, or the only one of its batch that waits, is its own.
 */
function recordRows(records: readonly WaitingRecord[], names: DeskInput['names']): Bare[] {
  const batches = new Map<string, WaitingRecord[]>();
  for (const r of records) if (r.batch && !r.revision && !r.promotion) batches.set(batchId(r.registry, r.batch), [...(batches.get(batchId(r.registry, r.batch)) ?? []), r]);
  const out: Bare[] = [];
  const done = new Set<string>();
  for (const r of records) {
    const id = r.batch && !r.revision && !r.promotion ? batchId(r.registry, r.batch) : null;
    const group = id ? batches.get(id)! : [];
    if (!id || group.length < 2) {
      out.push(recordRow(r, names));
      continue;
    }
    if (done.has(id)) continue;
    done.add(id);
    const href = `/?open=${encodeURIComponent(id)}`;
    const oldest = group.reduce((a, b) => (a.updated <= b.updated ? a : b));
    out.push({ id, lane: 'decide', form: 'batch', key: `${group.length} records`, keyHref: href, title: r.batch!, what: `${group.length} proposed records`, who: r.by ? { kind: 'person', name: r.by } : { kind: 'hub' }, where: names(r.workspace), space: names(r.workspace), at: oldest.updated, href, records: group.map((g) => g.ref).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })) });
  }
  return out;
}

/** Who found a conflict, as its card names them: the agent that filed it, the person it was filed for, or the hub when nobody did. */
const finder = (c: WaitingConflict): Asker => (!c.finder ? { kind: 'hub' } : 'agent' in c.finder ? { kind: 'agent', name: c.finder.agent, live: false } : { kind: 'person', name: c.finder.person });

function conflictRow(c: WaitingConflict): Bare {
  const [a = `Conflict ${c.number}`, b] = c.records;
  if (c.challenges) {
    const title = c.declined ? 'You turned down the last change. A new one is on the way.' : c.challenges === 1 ? 'An agent found a better way than this record. Change it?' : `Agents found ${c.challenges} better ways than this record. Take them all in one press, or open one.`;
    return { id: `conflict:${c.number}`, lane: 'decide', form: 'conflict', key: a, keyHref: `/?q=${encodeURIComponent(a)}`, title, what: 'challenge', who: finder(c), where: c.challenges === 1 ? `Challenge ${c.number}` : `${c.challenges} challenges`, at: c.filed, href: c.url };
  }
  const title = c.declined ? 'You turned down the last fix. A new one is on the way.' : c.way === 'none' ? 'These may disagree. Check and settle it.' : c.way === 'blend' ? 'These two records disagree. Merge them into one?' : 'These two records disagree. Change one to agree?';
  return { id: `conflict:${c.number}`, lane: 'decide', form: 'conflict', key: a, keyHref: `/?q=${encodeURIComponent(a)}`, ...(b ? { also: { key: b, href: `/?q=${encodeURIComponent(b)}` } } : {}), title, what: 'conflict', who: finder(c), where: `Conflict ${c.number}`, at: c.filed, href: c.url };
}

/** A conflict an agent settled alone: news the reader may undo, never an ask (VAN-3190). */
function settledRow(c: WaitingConflict): Bare {
  const [a = `Conflict ${c.number}`, b] = c.records;
  const title = c.way === 'none' ? 'An agent checked these and closed it: they do not clash.' : 'An agent fixed a clash between these records. Undo it if it is wrong.';
  return { id: `conflict:${c.number}`, lane: 'decide', form: 'conflict', key: a, keyHref: `/?q=${encodeURIComponent(a)}`, ...(b ? { also: { key: b, href: `/?q=${encodeURIComponent(b)}` } } : {}), title, what: 'settled', who: finder(c), where: `Conflict ${c.number}, settled by an agent`, at: c.settled ?? c.filed, href: c.url, plain: true };
}

/** A card the hub took off the reader's Inbox by a standing rule: news with what it did and the way back, never an ask (ask-rules.ts). */
function unaskedRow(u: Unasked, names: DeskInput['names']): Bare {
  return { id: `unasked:${u.key}`, lane: 'check', form: 'unasked', key: u.key, keyHref: itemHref(u), title: u.note, what: 'off your Inbox', who: { kind: 'hub' }, where: `${names(u.workspace)}, ${u.title}`, space: names(u.workspace), at: u.at, href: itemHref(u), plain: true };
}

function approvalRow(a: Approval): Bare {
  const enc = encodeURIComponent(a.key);
  return { id: `approval:${a.key}`, lane: 'approve', form: 'approval', key: a.source, keyHref: a.url ?? `/approval?key=${enc}`, title: a.title, what: a.kind ?? 'approval', who: a.requester ? { kind: 'person', name: a.requester } : { kind: 'system', name: a.source }, where: `${a.needed && a.needed > 1 ? `${a.approvedBy.length} of ${a.needed} approvals` : `${a.source} approvals`}${a.frees?.length ? `, frees ${a.frees.map((f) => f.key).join(', ')}` : ''}`, at: a.requestedAt, href: `/approval?key=${enc}` };
}

function gateRow(g: Gate): Bare {
  const href = gateHref(g);
  const base = { id: gateId(g), lane: 'approve', form: 'gate', keyHref: href, at: g.at, href } as const;
  if (isRelease(g)) return { ...base, key: g.title, title: g.was === null && g.kind === 'agent' ? `${g.title} is new, and waits for your yes.` : `Version ${g.version} of ${g.title} waits for your yes.`, what: g.kind === 'agent' ? 'agent version' : 'tool version', who: { kind: 'hub' }, where: g.kind === 'agent' ? 'Agents and skills' : 'Tools' };
  return { ...base, key: g.name, title: `${g.name} ${g.kind === 'connector' ? 'reads nothing' : 'sends nothing'} until an admin approves it.`, what: g.kind, who: g.by ? { kind: 'person', name: g.by } : { kind: 'hub' }, where: `${g.workspaceName}, ${g.what}`, space: g.workspaceName };
}

function insightRow(r: Row, names: DeskInput['names']): Bare {
  return { id: `check:${r.key}`, lane: 'check', form: 'insight', key: r.key, keyHref: itemHref(r), title: r.title, what: 'noticed', who: { kind: 'hub' }, where: `${names(r.workspace)}, Vantage noticed it`, space: names(r.workspace), at: r.updated, href: itemHref(r) };
}

/** A question's first sentence, cut short, as a row says what is stuck. */
export function firstWords(text: string, max = 90): string {
  // The first paragraph leads (the ask in a question, VAN-0010), as the words a person reads: a link's name, never its address.
  const plain = plainText(text.trim().split(/\n\s*\n/)[0] ?? '').replace(/[`*_>#]/g, '');
  const one = plain.split(/(?<=[.?!])\s/)[0] ?? plain;
  return one.length > max ? `${one.slice(0, max - 3).trimEnd()}...` : one;
}

function waitingRow(r: Row, why: readonly string[], proposal: boolean, approval: boolean, names: DeskInput['names'], q?: Question, plan?: PlanFacts, set?: RequestSet, starts?: string): Bare {
  const base = { key: r.key, keyHref: itemHref(r), title: r.title, who: itemAsker(r), at: r.updated, href: itemHref(r), space: names(r.workspace), class: r.class };
  if (why.includes('answer its question')) {
    // The one who asked wants the answer; an agent that asked and let go reads as stopped, not as at work (VAN-5024).
    const asked = q ? { who: q.by, asks: firstWords(q.text), ...(q.head ? { head: q.head } : {}), ...(q.labels && !q.step ? { labels: q.labels } : {}), ...(q.by.kind === 'agent' ? { agent: q.working ? ('working' as const) : ('stopped' as const) } : {}) } : {};
    // A step is a thing to do: it sits under Do, as a card of the work it blocks (VAN-3188).
    return { ...base, ...asked, id: `item:${r.key}`, lane: q?.step ? 'do' : 'answer', form: 'question', what: q?.step ? 'to do' : 'question', where: names(r.workspace) };
  }
  // A finished sprint asks for its review once (VAN-3211), dated from when it finished.
  if (plan?.review) return { ...base, id: `item:${r.key}`, lane: 'answer', form: 'review', title: `Review ${r.title}`, what: 'sprint review', who: { kind: 'hub' }, asks: reviewLine(plan.review), where: names(r.workspace), at: plan.review.finished, plan };
  if (proposal) return { ...base, id: `item:${r.key}`, lane: 'approve', form: 'proposal', what: 'roadmap change', where: `${names(r.workspace)}, needs your OK`, ...(starts ? { title: `"${starts}" has started. Some of its work changed and needs your OK.` } : {}) };
  // An approval waits on the reader's yes; any other move of theirs (a triage, a start) is a choice they make, under Decide.
  return { ...base, id: `item:${r.key}`, lane: approval ? 'approve' : 'decide', form: 'move', what: r.state, where: why[0] ? `${names(r.workspace)}, your turn: ${why[0]}` : names(r.workspace), ...(plan ? { plan } : {}), ...(set ? { set } : {}) };
}

/** A task of the reader's own: what it frees is its weight's, and Done is its one act. */
function taskRow(r: Row, names: DeskInput['names']): Bare {
  // A checkpoint's ask opens its person's pack (VAN-3161); its key still opens the task.
  const ask = askLabels(r.labels);
  if (ask) return { id: `item:${r.key}`, lane: 'do', form: 'task', class: r.class, key: r.key, keyHref: itemHref(r), title: r.title, what: 'to do', who: itemAsker(r), where: names(r.workspace), space: names(r.workspace), at: r.updated, href: packHref(r.workspace, ask.checkpoint, ask.round) };
  return { id: `item:${r.key}`, lane: 'do', form: 'task', class: r.class, key: r.key, keyHref: itemHref(r), title: r.title, what: 'to do', who: itemAsker(r), where: names(r.workspace), space: names(r.workspace), at: r.updated, href: itemHref(r) };
}

function mentionRow(m: MentionItem): Bare {
  const plain = !asksSomething(m.text);
  const key = m.record ?? m.documentName;
  return { id: `mention:${m.commentId}`, lane: 'answer', form: 'mention', key, keyHref: m.link, title: m.text, what: 'mention', who: m.authorLabel ? { kind: 'person', name: m.authorLabel } : { kind: 'hub' }, where: `in ${m.documentName}`, at: m.createdAt.toISOString(), href: m.link, ...(plain ? { plain: true as const } : {}) };
}

function checkRow(r: Row, form: 'orphan' | 'freed' | 'stopped' | 'due', names: DeskInput['names']): Bare {
  const where = names(r.workspace);
  const words = {
    orphan: { what: 'orphan', where: `${where}, shipped, and nothing says whose turn it is` },
    freed: { what: 'free to start', where: `${where}, what it waited on is done` },
    stopped: { what: 'stopped', where: `${where}, ${r.resume ?? 'waiting for its agent to come back'}` },
    due: { what: r.due?.overdue ? 'overdue' : 'due soon', where: `${where}, due ${r.due?.date ?? ''}`.trim() },
  }[form];
  return { id: `check:${r.key}`, lane: form === 'freed' ? 'start' : 'check', form, key: r.key, keyHref: itemHref(r), title: r.title, what: words.what, who: itemAsker(r), where: words.where, space: where, at: r.updated, href: itemHref(r) };
}

/** Forms whose key is an item's, so the item's weight is theirs. */
export const ITEM_FORMS: ReadonlySet<RowForm> = new Set(['proposal', 'move', 'task', 'question', 'insight', 'orphan', 'freed', 'stopped', 'due', 'review']);

/** The queue: every row once, by lane in the order that unblocks the most, the heaviest first in each lane. */
export function deskQueue(i: DeskInput): Desk {
  const w = i.mine.waiting;
  const seen = new Set<string>();
  const items = [...w.rows, ...i.orphan, ...i.freed, ...i.mine.stopped.rows, ...i.mine.due.rows, ...(i.mine.start?.rows ?? [])];
  const askers = new Map(items.flatMap((r) => (r.asker && r.asker !== i.me ? [[r.key, r.asker] as const] : [])));
  const weigh = (r: Bare, by?: string): DeskRow => ({ ...r, ...fromOf(r, askers), ...askOf(r, i), ...goOf(r, i), weight: i.weights?.get(by ?? (ITEM_FORMS.has(r.form) ? r.key : '')) ?? NO_WEIGHT });
  const once = (bare: readonly Bare[]): DeskRow[] =>
    bare.map((r) => weigh(r)).filter((r) => {
      const k = r.form === 'record' || r.form === 'batch' || r.form === 'conflict' || r.form === 'approval' || r.form === 'gate' || r.form === 'mention' ? r.id : r.key;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  // A record weighs the open items that name it as their decision, so its weight is found by its id.
  const recordIds = new Map(w.records.rows.map((r) => [r.ref, r.id]));
  const decide = once([...w.conflicts.rows.map(conflictRow), ...recordRows(w.records.rows, i.names)]).map((r) => (r.form === 'record' ? weigh(r, recordIds.get(r.key)) : r));
  // An item free to start reads as that, not as one more move that waits on its owner.
  const freed = new Set(i.freed.filter((r) => !w.frees?.[r.key]).map((r) => r.key));
  const asked = (r: Row): boolean => (w.why[r.key] ?? []).includes('answer its question');
  const tasks = i.tasks ?? new Set<string>();
  const came = (b: Bare): Bare => ({ ...b, at: (b.form === 'review' ? undefined : i.since?.get(b.key)) ?? b.at });
  // Each open question is one row: a step under Do, any other under Answer (VAN-3188).
  const questions = w.rows.filter(asked).map((r) => waitingRow(r, w.why[r.key] ?? [], false, false, i.names, i.questions?.get(r.key))).map(came);
  const todo = once([...questions.filter((r) => r.lane === 'do'), ...w.rows.filter((r) => tasks.has(r.key) && !asked(r)).map((r) => came(taskRow(r, i.names)))]);
  const moves = once([...w.rows.filter((r) => !i.insights.has(r.key) && !freed.has(r.key) && !tasks.has(r.key) && !asked(r) ).map((r) => waitingRow(r, w.why[r.key] ?? [], i.proposals.has(r.key), w.approvals.includes(r.key), i.names, undefined, i.plans?.get(r.key), i.sets?.get(r.key), i.proposalAsks?.get(r.key)?.starts)).map(came), ...(i.mine.elsewhere?.rows ?? []).map(approvalRow), ...(i.gates ?? []).map(gateRow)]);
  const mentions = i.mentions.map(mentionRow);
  const answer = [...once([...questions.filter((r) => r.lane === 'answer'), ...mentions.filter((m) => !m.plain)]), ...moves.filter((r) => r.lane === 'answer')];
  // One row per workspace and detector, so a detector's first run never buries the rest.
  const noticed = w.insights.map((g): Bare => ({ ...noticedRow(g), ...(g.keys.length > 1 ? { more: g.keys.slice(1) } : {}) }));
  function noticedRow(g: (typeof w.insights)[number]): Bare {
    return { ...insightRow(g.first, i.names), ...(g.total > 1 ? { title: `${g.first.title}, and ${g.total - 1} more like it`, what: `noticed ${g.total} times` } : {}) };
  }
  const check = once([...noticed, ...i.orphan.map((r) => ({ ...checkRow(r, 'orphan', i.names), ...(i.closes?.has(r.key) ? { closes: true as const } : {}) })), ...i.mine.stopped.rows.filter((r) => !i.carried?.has(r.key)).map((r) => checkRow(r, 'stopped', i.names)), ...i.mine.due.rows.map((r) => checkRow(r, 'due', i.names))]);
  // Upkeep is read first, so a thing due or stopped says so rather than sitting among what to start.
  // What the reader moves only by starting it: what just came free first, then the rest nobody holds or was handed (ORC-4026).
  const freedRows = once(i.freed.map((r) => checkRow(r, 'freed', i.names))).sort(byWeight);
  const start = [...freedRows, ...once((i.mine.start?.rows ?? []).map((r) => ({ ...waitingRow(r, w.why[r.key] ?? [], false, false, i.names), lane: 'start' as const }))).sort(byWeight)];
  // A ruling that holds work is asked before any approval: the approvals wait on what it decides (VAN-0025).
  const holdsOf = (r: DeskRow): readonly string[] => [...new Set((r.form === 'batch' ? (r.records ?? []) : [r.form === 'conflict' ? r.id : r.key]).flatMap((ref) => i.holds?.get(ref) ?? []))];
  const rulings = decide.flatMap((r): DeskRow[] => {
    const holds = holdsOf(r);
    return holds.length ? [{ ...r, lane: 'approve', holds, holdsUp: holds.length === 1 ? `${holds[0]} waits on this ruling` : `${holds.length} items wait on this ruling` }] : [];
  });
  const lifted = new Set(rulings.map((r) => r.id));
  decide.splice(0, decide.length, ...decide.filter((r) => !lifted.has(r.id)));
  const approve = [...rulings, ...moves.filter((r) => r.lane === 'approve')];
  decide.push(...moves.filter((r) => r.lane === 'decide'));
  const lanes: Record<Lane, DeskRow[]> = { decide: decide.sort(byWeight), approve: approve.sort(byWeight), answer: answer.sort(byWeight), do: todo.sort(byWeight), start, check: check.sort(byWeight) };
  const rows = LANES.flatMap((l) => lanes[l]);
  const starts = i.mine.start ?? { rows: [], total: 0 };
  const left = (l: { readonly rows: readonly unknown[]; readonly total: number } | undefined): number => (l ? Math.max(0, l.total - l.rows.length) : 0);
  // An ask past its list's page is still an ask, so the badge counts it.
  const unread = left(w.records) + left(w.conflicts) + left(w) + left(i.mine.elsewhere);
  // The asks a person acts on count; what they start and upkeep keep their own counts and never reach the badge (VAN-5044 point 3).
  const counts = { all: rows.length - check.length - start.length + unread, decide: decide.length, approve: approve.length, answer: answer.length, do: todo.length, start: start.length, check: check.length };
  const more = unread + left(starts) + left(i.mine.stopped);
  return { rows, mentioned: [...mentions.filter((m) => m.plain), ...(w.conflicts.news ?? []).map(settledRow), ...(w.unasked ?? []).map((u) => unaskedRow(u, i.names))].map((m) => weigh(m)).sort(byAge), counts, more };
}

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

/** Who started a row's item, and whose move it is: the reader's on every row that asks them. */
function goOf(r: Bare, i: DeskInput): Pick<DeskRow, 'started'> {
  const s = ITEM_FORMS.has(r.form) ? i.started?.get(r.key) : undefined;
  return s ? { started: startedText(isAsk(r.lane) ? { by: s.by, turn: YOUR_TURN } : s) } : {};
}

/** How much a row asks of the reader and what it holds up, where the hub can tell (VANW-6609). */
function askOf(r: Bare, i: DeskInput): Pick<DeskRow, 'effort' | 'holdsUp'> {
  // Work nobody started that started work waits for says how much that is, whatever else it asks.
  const frees = ITEM_FORMS.has(r.form) ? i.mine.waiting.frees?.[r.key] : undefined;
  return { ...effortOf(r, i), ...(frees ? { holdsUp: `Nobody started it, and started work waits: ${waitOnIt(frees.behind.length)}` } : {}) };
}

function effortOf(r: Bare, i: DeskInput): Pick<DeskRow, 'effort' | 'holdsUp'> {
  switch (r.form) {
    case 'proposal': {
      const a = i.proposalAsks?.get(r.key);
      if (!a) return { effort: { kind: 'press' } };
      const detail = a.adds === a.changes ? `adds ${plural(a.adds, 'item')}` : plural(a.changes, 'change');
      return { effort: { kind: 'press', detail }, ...(a.holds ? { holdsUp: a.holds } : {}) };
    }
    case 'approval':
    case 'gate':
      return { effort: { kind: 'press' } };
    case 'move':
      return r.lane === 'approve' ? { effort: { kind: 'press' } } : {};
    case 'question': {
      const n = r.lane === 'answer' ? (i.questions?.get(r.key)?.choices ?? 0) : 0;
      return n > 1 ? { effort: { kind: 'pick', detail: `${n} choices` } } : {};
    }
    case 'record':
    case 'conflict':
      return r.plain ? {} : { effort: { kind: 'thought', detail: 'a ruling' } };
    case 'batch':
      return { effort: { kind: 'thought', detail: plural(r.records?.length ?? 1, 'ruling') } };
    default:
      return {};
  }
}
