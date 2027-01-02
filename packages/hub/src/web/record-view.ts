/**
 * One record's page (VAN-5107, VAN-5067), read as an official
 * paper is: its key and title, where it stands, then the decision point by
 * point, each beside the records it cites. What it asks a person stands
 * above the decision while it waits (VAN-0024), and the rule it sets, the
 * work it owes, and who signed it stand under it. Every other part
 * follows in one order. What it connects to is one card beside the title
 * (record-ties.ts). This shapes the page; the app draws it.
 */
import { FATE_TEXT } from '../tracking/ruling-work.ts';
import type { KeyLinks } from '@vantage/model';
import type { RecordItem } from '../decisions/items.ts';
import { keptRecord, recordUrl } from '../decisions/read.ts';
import { contentText } from '../decisions/revision-text.ts';
import { blocksOf, changedPoints, citesIn, headed } from '../decisions/points.ts';
import { GONE, staleIn, type Leans, type Tie } from '../decisions/ties.ts';
import { STATUS_LABEL, type Decision, type DecisionStatus, type RulingSuggestion } from '../decisions/types.ts';
import { calendarDay, dayOf } from '../day.ts';
import { askCard } from '../decisions/ask.ts';
import type { AskCard } from '../tracking/questions.ts';
import { userWho, type Who } from '../auth/address.ts';
import { bodyHtml, waitingWords, type RulingAs } from './decisions-page.ts';
import type { Prose } from './desk-stage-model.ts';
import type { NotesModel } from './notes-model.ts';
import { historyLines, type HistoryLine, type RecordAround } from './record-page.ts';
import type { TiesCard } from './record-ties.ts';
import type { RecordSteps } from './records-page.ts';
import { nameOf } from './people.ts';
import { itemUrl } from './work-views.ts';

/** What heads a linked row: an item's ring, or an icon. */
export type RailMark = { readonly ring: RecordItem['class'] } | { readonly icon: 'warn' | 'check' };

/** One linked thing: its mark, its key, its title, and a note. */
export interface RailRow {
  readonly href: string;
  readonly mark: RailMark;
  readonly key: string;
  readonly title: string;
  readonly note?: string;
}

/** A titled list of linked things; `extra` is a line under it. */
export interface RailList {
  readonly title: string;
  readonly rows: readonly RailRow[];
  readonly extra?: string;
}

/** A record named beside the point that cites it, and where to go when it no longer holds. */
export interface MarginNote {
  readonly ref: string;
  readonly title: string;
  readonly href: string;
  /** Its state, when people no longer follow it. */
  readonly gone?: string;
  readonly see?: { readonly ref: string; readonly href: string };
}

/** One block of the decision as the page sets it: a heading, or a point, a bullet, or prose with what it cites beside it. */
export type DecisionPart =
  | { readonly kind: 'heading'; readonly text: string; readonly small: boolean }
  | { readonly kind: 'point' | 'bullet' | 'prose'; readonly n?: number; readonly html: string; readonly notes: readonly MarginNote[]; readonly changed?: string };

/** One signature under the decision: what these people did, their names, and the lines under them. */
export interface SignOff {
  readonly label: string;
  readonly people: readonly Who[];
  readonly lines: readonly string[];
}

/** How to cite it: its key, the name that never changes, and the keys it held before. */
export interface CiteAs {
  readonly ref: string;
  readonly machine: string;
  readonly was?: string;
}

/** A pending revision's diff, line by line, each added, removed, or kept. */
export type DiffLine = { readonly add: string } | { readonly del: string } | { readonly same: string };

/** A record people no longer follow: the one to follow instead, or why there is none. */
export interface RecordEnded {
  readonly says: string;
  readonly next?: { readonly ref: string; readonly href: string; readonly title: string };
}

/** What the record waits for, when the reader does not rule it. */
export interface RecordBanner {
  readonly text: string;
  readonly diff?: readonly DiffLine[];
}

/** What the record asks, as the one question card; `answers` when the reader is a person it waits on, else the card is read only. */
export interface RecordAskView {
  readonly card: AskCard;
  readonly answers: boolean;
}

/** The ruling at the top when the record waits on the reader and asks no question: what they rule, then Accept and Decline. */
export interface RecordRuling {
  readonly bold?: string;
  readonly what: string;
  /** An admin rules for the record's owner (VAN-3073). */
  readonly forOwner: boolean;
  readonly diff?: readonly DiffLine[];
  /** The reader's own revision came back, because the record changed in the same lines (VAN-3087): what changed since, under what they proposed. The card then offers only Drop it. */
  readonly since?: readonly DiffLine[];
  /** The ruling someone suggested, which the bar leads with and fills in (VAN-3158). */
  readonly suggested?: RulingSuggestion;
}

export interface RecordView {
  readonly ref: string;
  readonly href: string;
  readonly title: string;
  readonly status: DecisionStatus;
  readonly statusLabel: string;
  readonly category: string;
  /** The day it was decided and the day its text last changed, each as written and as said. */
  readonly decided?: { readonly at: string; readonly day: string };
  readonly changed?: { readonly at: string; readonly day: string };
  /** Who it waits on, while it waits. */
  readonly waitsOn?: readonly Who[];
  /** What waits on the reader, when it is nothing (VAN-0014 point 10); a record they rule asks it above the decision. */
  readonly waits?: string;
  readonly ended?: RecordEnded;
  readonly banner?: RecordBanner;
  /** The records its decision cites that no longer hold, while it does. */
  readonly stale: readonly { readonly ref: string; readonly title: string; readonly href: string }[];
  readonly ruling?: RecordRuling;
  /** What it asks the person it waits on, while it waits (VAN-0024). */
  readonly ask?: RecordAskView;
  readonly ties: TiesCard;
  readonly decision: readonly DecisionPart[];
  /** The rule it sets: where it stands, its words, and who follows it. */
  readonly rule?: { readonly says: string; readonly standard?: string; readonly text: string; readonly binds: string };
  /** The work its decision owes, and the heading over it. */
  readonly work?: { readonly title: string; readonly rows: readonly RailRow[] };
  /** The open work a ruling would move. */
  readonly moves: readonly RailList[];
  readonly signed: readonly SignOff[];
  readonly cite: CiteAs;
  /** What its person said, which the Decision rests on (VAN-0015): what they decided, as the hub wrote it for every reader, and word for word only for those who decided it (VAN-0030). */
  readonly said?: { readonly words: readonly string[]; readonly exact?: readonly string[] };
  /** The open challenges to its Decision (VAN-0015): each a better way an agent found, waiting on its rulers. */
  readonly challenges?: readonly { readonly href: string; readonly name: string; readonly passage: string; readonly better: string; readonly reason: string; readonly note: string }[];
  readonly context: Prose;
  /** What follows from it, under each heading its writer gave. */
  readonly consequences: readonly { readonly title?: string; readonly body: Prose }[];
  readonly alternatives: readonly { readonly option: Prose; readonly body: Prose }[];
  /** What the writing agent worked out, which binds nobody, and why nobody has run it yet. */
  readonly design?: { readonly body: Prose; readonly unproven?: string };
  readonly history: readonly HistoryLine[];
  readonly notes: NotesModel;
  /** Where it sits in its list, for J and K. */
  readonly steps?: RecordSteps;
}

const nameFor = (w: Who): string => (typeof w === 'string' ? nameOf(w) : w.name);
const sameWho = (a: Who, b: Who): boolean => (typeof a === 'object' && typeof b === 'object' && a.id && b.id ? a.id === b.id : nameFor(a) === nameFor(b));

/** Who put their name to it: who decided and accepted it, or who it waits on, then who owns it and who wrote it. */
function signedOf(d: Decision, who: RecordAround['who']): SignOff[] {
  const wrote: SignOff[] = d.authors.length ? [{ label: d.status === 'proposed' ? 'Proposed by' : 'Written by', people: d.authors.map(who), lines: [] }] : [];
  if (d.status === 'proposed') {
    const w = d.waitsOn;
    const rulers = (w ? w.rulers : d.owner ? [d.owner] : d.deciders).map(who);
    return [{ label: 'Waits on', people: rulers, lines: [...(rulers.length ? [] : ['Nobody yet']), ...(w ? [`${w.approvals.length} of ${w.needs} approved`, ...w.approvals.map((a) => (a.for ? `${a.by} for ${a.for}` : a.by))] : [])] }, ...wrote];
  }
  const decided = d.decidedOn ? calendarDay(d.decidedOn) : undefined;
  const deciders = d.deciders.map(who);
  const acceptor = d.accepted ? userWho(d.accepted.userId, d.accepted.by ?? 'A person no longer here') : undefined;
  const on = d.accepted ? calendarDay(dayOf(d.accepted.at)) : undefined;
  const through = d.accepted?.via ? [`through ${d.accepted.via}`] : [];
  const one = !!acceptor && (!deciders.length || (deciders.length === 1 && sameWho(deciders[0]!, acceptor)));
  const line = (parts: readonly (string | undefined)[]): string[] => (parts.some(Boolean) ? [parts.filter(Boolean).join(', ')] : []);
  const owner = d.owner ? who(d.owner) : undefined;
  const named = [...deciders, ...(acceptor ? [acceptor] : [])];
  return [
    ...(one
      ? [{ label: 'Decided and accepted by', people: [acceptor], lines: line([decided && `Decided ${decided}`, on !== decided ? on && `accepted ${on}` : undefined, ...through]) }]
      : [
          ...(deciders.length ? [{ label: 'Decided by', people: deciders, lines: line([decided && `Decided ${decided}`]) }] : []),
          ...(acceptor ? [{ label: 'Accepted by', people: [acceptor], lines: line([on && `Accepted ${on}`, ...through]) }] : []),
        ]),
    ...(owner && !named.some((n) => sameWho(n, owner)) ? [{ label: 'Owned by', people: [owner], lines: [] }] : []),
    ...wrote,
  ];
}

/** The decision block by block. A record is named beside the first block that cites it, and not where the block opens with its key: that block names it already. */
function decisionOf(d: Decision, leans: Leans, links: KeyLinks, changed: ReadonlyMap<number, string>): DecisionPart[] {
  const named = new Set<string>([d.ref]);
  return blocksOf(d.decision).map((b, i): DecisionPart => {
    if (b.kind === 'heading') return { kind: 'heading', text: b.text, small: b.level > 3 };
    const fresh = [...new Map(citesIn(b.md).flatMap((c) => (leans.cited.has(c) ? [[leans.cited.get(c)!.ref, leans.cited.get(c)!] as const] : []))).values()].filter((t) => !named.has(t.ref));
    for (const t of fresh) named.add(t.ref);
    const opens = citesIn(b.md.trim().slice(0, 24)).some((c) => b.md.trim().replace(/^[*[(]+/, '').startsWith(c));
    const day = b.kind === 'point' ? changed.get(b.n) : undefined;
    return { kind: b.kind, ...(b.kind === 'point' ? { n: b.n } : {}), html: bodyHtml(`${d.id}-d${i}`, b.md, links), notes: opens ? [] : fresh.map(noteOf), ...(day ? { changed: `This point changed ${calendarDay(day)}` } : {}) };
  });
}

const noteOf = (t: Tie): MarginNote => ({ ref: t.ref, title: t.title, href: t.href, ...(GONE.has(t.status) ? { gone: STATUS_LABEL[t.status] } : {}), ...(t.next ? { see: t.next } : {}) });

/** A diff's lines as a page draws them. */
export const diffLines = (lines: readonly string[]): DiffLine[] => lines.map((l) => (l.startsWith('+ ') ? { add: l } : l.startsWith('- ') ? { del: l } : { same: l }));
const diffOf = (d: Decision): DiffLine[] => diffLines(d.revision!.diff);

/** Who proposes the pending revision and why (VAN-3087). */
function revisionSaid(d: Decision): string {
  const r = d.revision!;
  return `${r.by ?? 'Someone no longer here'}${r.via ? ` through ${r.via}` : ''} proposes a change to its ${r.fields.join(', ')}: ${r.why}.`;
}

/**
 * Who rules the record as the page draws it. A revision that clashes with the record as it reads now waits on its
 * proposer alone (VAN-3087): they see their own card, and nobody else, an admin among them, is offered a ruling.
 */
const rulingAs = (d: Decision, ruling: RulingAs): RulingAs => (d.status === 'accepted' && d.revision?.clash ? d.revision.mine : ruling);

function endedOf(d: Decision): RecordEnded | undefined {
  if (d.status === 'superseded') return d.supersededBy ? { says: 'This one keeps the reasons it had.', next: { ref: d.supersededBy.ref, href: recordUrl(d.workspace, d.supersededBy.ref), title: d.supersededBy.title } } : { says: 'Another decision took its place.' };
  if (d.status === 'deprecated') return { says: 'Nothing took its place. This one keeps the reasons it had.' };
  if (d.status === 'declined') return { says: 'It was declined. Its history says why.' };
  return undefined;
}

function banner(d: Decision, ruling: RulingAs): RecordBanner | undefined {
  if (ruling || GONE.has(d.status)) return undefined;
  if (d.status === 'accepted' && d.revision?.clash) return { text: `${revisionSaid(d)} The record changed in the same lines since, so it is back with ${d.revision.by ?? 'its proposer'} to write again. Until then, the record below still applies.`, diff: diffOf(d) };
  if (d.status === 'accepted' && d.revision) return { text: `${revisionSaid(d)} Waiting for ${d.waitsOn?.rulers.join(', ') || 'its approvers'}. Until then, the record below still applies.`, diff: diffOf(d) };
  if (d.promotion) return { text: `Moving to ${d.promotion.to}. Waiting for ${d.promotion.owner} to accept.` };
  if (d.status !== 'proposed') return undefined;
  return { text: waitingWords(d) };
}

function rulingOf(d: Decision, ruling: RulingAs): RecordRuling | undefined {
  const r = bareRuling(d, ruling);
  return r && d.waitsOn?.suggested ? { ...r, suggested: d.waitsOn.suggested } : r;
}

function bareRuling(d: Decision, ruling: RulingAs): RecordRuling | undefined {
  if (!ruling) return undefined;
  if (d.status === 'accepted' && d.revision?.clash) return { bold: 'Your revision needs writing again.', what: `The record changed in the same lines since you proposed it, so the hub could not carry it over. Ask your agent to write it again, or drop it.`, forOwner: false, diff: diffOf(d), since: diffLines(d.revision.clash) };
  if (d.status === 'accepted' && d.revision) return { bold: 'You decide this revision.', what: `${revisionSaid(d)}${d.revision.moved ? ' The record changed since. The lines below are the revision on the record as it reads now.' : ''} Accept to apply it. Decline to keep the record as it is.${ruling === 'admin' ? ' As an admin, you decide for them.' : ''}`, forOwner: ruling === 'admin', diff: diffOf(d) };
  if (ruling === 'admin') return { what: `Waiting for ${d.promotion?.owner ?? (d.waitsOn?.rulers.length ? d.waitsOn.rulers.join(', ') : (d.owner ?? 'its decision makers'))}. As an admin, you can ${d.promotion ? `accept or decline its move to ${d.promotion.to}` : 'accept or decline it'} for them.`, forOwner: true };
  if (d.status === 'accepted' && d.promotion) return { what: `This record asks to move to ${d.promotion.to}. Accept to make it apply to your whole area.`, forOwner: false };
  const changes = [...(d.supersedes ? [`supersedes ${d.supersedes.ref}`] : [])].join(', ');
  const many = d.waitsOn && d.waitsOn.needs > 1 ? ` It needs ${d.waitsOn.needs} approvals and has ${d.waitsOn.approvals.length}.` : '';
  return { bold: 'You decide this record.', what: `${changes ? `It ${changes}.` : ''}${many}`.trim(), forOwner: false };
}

/** Who follows a rule and how firmly, as a sentence: "People and agents must follow it." */
function bindsWords(binds: readonly string[], binding: string, locked: boolean): string {
  const who = binds.length > 1 ? `${binds.slice(0, -1).join(', ')} and ${binds.at(-1)}` : (binds[0] ?? 'everyone');
  return `${who.charAt(0).toUpperCase()}${who.slice(1)} ${binding.toLowerCase()} follow it${locked ? ', with no exceptions' : ''}.`;
}

/** The rule the record sets in the standard, or would set, or set once. */
function ruleOf(d: Decision, standard: string): RecordView['rule'] {
  const x = d.position;
  if (!x) return undefined;
  const live = d.status === 'proposed' || d.status === 'accepted';
  return { says: d.status === 'proposed' ? 'The rule it would add to' : live ? 'Its rule in' : 'It set a rule in the standard', ...(live ? { standard } : {}), text: x.line, binds: `${live ? bindsWords(x.binds, x.binding, !!x.locked) : 'Nobody follows it now.'}${d.reach ? ` It ${d.reach}.` : ''}` };
}

/** The day the record's own text last changed. Filing it, accepting it, and a revision that still waits change no word of it. */
function rewordedOn(newestFirst: RecordAround['revisions']): string | undefined {
  const text = (v: (typeof newestFirst)[number]): string => contentText(keptRecord(v.snapshot));
  const at = newestFirst.slice(0, -1).find((v, i) => text(v) !== text(newestFirst[i + 1]!));
  return at && dayOf(at.created_at);
}

const prose = (html: string): Prose => ({ html });

/** The ask while the record waits as proposed; an admin's answer rules for the person it waits on (VAN-3073). */
function askOfView(d: Decision, ruling: RulingAs): RecordAskView | undefined {
  if (!d.ask || d.status !== 'proposed' || d.promotion) return undefined;
  const card = askCard({ ref: d.ref, ask: d.ask, askFirst: d.askFirst }, d.waitsOn?.suggested ? `${d.waitsOn.suggested.by} picks ${d.waitsOn.suggested.ruling === 'accept' ? 'accepting it' : 'declining it'}: ${d.waitsOn.suggested.note}` : undefined);
  return { card: ruling === 'admin' ? { ...card, api: `${card.api}?forOwner=true` } : card, answers: !!ruling };
}

/** What the page reads beside the record itself. */
export interface RecordTied {
  readonly leans: Leans;
  readonly card: TiesCard;
}

/** One record's page; `rules` says the reader is a person it waits on, `around` is what the hub keeps beside it, and `tied` what it connects to. */
export function recordView(d: Decision, space: string, links: KeyLinks, rules: RulingAs, around: RecordAround, tied: RecordTied, steps?: RecordSteps): RecordView {
  const ruling = rulingAs(d, rules);
  const work = around.items.map((i): RailRow => ({ href: itemUrl(i.workspace, i.key), mark: { ring: i.class }, key: i.key, title: i.title, note: i.stateText }));
  const shaken = (around.shaken?.items ?? []).map((s): RailRow => ({ href: s.url, mark: { icon: 'warn' }, key: s.key, title: s.title }));
  const hiddenWork = around.shaken?.hidden ? ` ${around.shaken.hidden} more in places you cannot open.` : '';
  const under = (around.work?.items ?? []).map((i): RailRow => ({ href: i.url, mark: { icon: i.fate === 'stays' ? 'check' : 'warn' }, key: i.key, title: i.title, note: FATE_TEXT[i.fate] }));
  const hiddenUnder = around.work?.hidden ? `${around.work.hidden} more in places you cannot open.` : '';
  const moves: RailList[] = [
    ...(under.length || hiddenUnder ? [{ title: 'What Accept does to open work', rows: under, ...(hiddenUnder ? { extra: hiddenUnder } : {}) }] : []),
    ...(shaken.length || hiddenWork ? [{ title: 'Approved work this moves', rows: shaken, extra: `Accepting it puts this work out of date. Each owner then says it still holds, or sends it back to be shaped.${hiddenWork}` }] : []),
  ];
  const ask = askOfView(d, ruling);
  // The question card is the ruling when the record asks one; a revision or a record with no ask keeps Accept and Decline.
  const r = ask?.answers ? undefined : rulingOf(d, ruling);
  const b = banner(d, ruling);
  const ended = endedOf(d);
  const rule = ruleOf(d, `/w/${encodeURIComponent(space)}/standard`);
  const proposed = d.status === 'proposed';
  const reworded = rewordedOn(around.revisions);
  const kept = [...around.revisions].reverse().map((v) => ({ day: dayOf(v.created_at), decision: typeof v.snapshot['decision'] === 'string' ? v.snapshot['decision'] : '' }));
  const changed = d.decidedOn && !proposed ? changedPoints(d.decision, kept, d.decidedOn) : new Map<number, string>();
  return {
    ref: d.ref,
    href: recordUrl(d.workspace, d.ref),
    title: d.title,
    status: d.status,
    statusLabel: STATUS_LABEL[d.status],
    category: d.categoryName,
    ...(d.decidedOn && !proposed ? { decided: { at: d.decidedOn, day: calendarDay(d.decidedOn) } } : {}),
    ...(reworded && reworded !== d.decidedOn ? { changed: { at: reworded, day: calendarDay(reworded) } } : {}),
    ...(proposed && d.waitsOn ? { waitsOn: d.waitsOn.rulers.map(around.who) } : {}),
    ...(r || ask?.answers ? {} : { waits: 'Nothing here waits on you' }),
    ...(ended ? { ended } : {}),
    ...(b ? { banner: b } : {}),
    stale: staleIn(d, tied.leans.ties).map((t) => ({ ref: t.ref, title: t.title, href: t.href })),
    ...(r ? { ruling: r } : {}),
    ...(ask ? { ask } : {}),
    ties: tied.card,
    decision: decisionOf(d, tied.leans, links, changed),
    ...(rule ? { rule } : {}),
    ...(work.length ? { work: { title: proposed ? 'The work it would owe' : 'The work it owes', rows: work } } : {}),
    moves,
    signed: signedOf(d, around.who),
    cite: { ref: d.ref, machine: d.machineRef, ...(d.aliases.length ? { was: `Was ${d.aliases.join(', ')}` } : {}) },
    ...(d.words.some((w) => w) || d.said.length ? { said: { words: d.words.filter((w) => w), ...(d.said.length ? { exact: d.said } : {}) } } : {}),
    ...(d.challenges.length ? { challenges: d.challenges.map((c) => ({ href: `/conflicts/${c.number}`, name: `Challenge ${c.number}`, passage: c.passage, better: c.by ? `Replace this record with ${c.by.ref}, ${c.by.title}.` : (c.better ?? ''), reason: c.reason, note: `Filed ${calendarDay(c.filed)}. ${c.changes ? `It changes ${c.changes} passages of this record, this one first. ` : ''}${c.declined ? 'Its deciders declined this change; a better one is owed.' : 'Waits on its deciders.'}` })) } : {}),
    context: prose(bodyHtml(`${d.id}-c`, d.context, links)),
    consequences: (d.consequences.trim() ? headed(d.consequences) : [{ md: '' }]).map((x, i) => ({ ...('title' in x && x.title ? { title: x.title } : {}), body: prose(bodyHtml(`${d.id}-q${i}`, x.md, links)) })),
    alternatives: d.alternatives.map((a, i) => ({ option: prose(bodyHtml(`${d.id}-o${i}`, a.option, links)), body: prose(bodyHtml(`${d.id}-a${i}`, a.rejected, links)) })),
    ...(d.design.trim() ? { design: { body: prose(bodyHtml(`${d.id}-g`, d.design, links)), ...(d.unproven ? { unproven: `${d.unproven.replace(/^nobody has run its Design/, 'Nobody has run it yet')}. No record builds on it until then.` } : {}) } } : {}),
    history: historyLines(around.revisions),
    notes: around.notes,
    ...(steps ? { steps } : {}),
  };
}
