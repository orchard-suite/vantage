/**
 * One record's page (VAN-5017, VAN-5044, VAN-5067): when it waits on a
 * person it opens with what it asks them (VAN-0024), the one question card
 * with its choices and the writer's pick, which the person it waits on
 * answers in one press; a record with no ask opens with Accept and Decline
 * there instead. Then what it decides, in full, the rule it adds to the
 * standard, and the work it owes with each item's state. The text follows,
 * with how it connects (the records it leans on and the boxes that use
 * it) and who rules it beside it. This shapes the page; the app draws it.
 */
import { FATE_TEXT } from '../tracking/ruling-work.ts';
import type { KeyLinks } from '@vantage/model';
import type { AccessibleWorkspace } from '../authz.ts';
import type { Backlinks } from '../decisions/backlinks.ts';
import type { RecordItem } from '../decisions/items.ts';
import { recordUrl } from '../decisions/read.ts';
import { STATUS_LABEL, type Decision, type DecisionStatus, type DecisionStub, type RulingSuggestion } from '../decisions/types.ts';
import { calendarDay, shortDay } from '../day.ts';
import { splitDecision } from '../decisions/lead.ts';
import { askCard } from '../decisions/ask.ts';
import type { AskCard } from '../tracking/questions.ts';
import { named } from './marks.ts';
import { userWho, type Who } from '../auth/address.ts';
import { bodyHtml, keyedHtml, waitingWords, type RulingAs } from './decisions-page.ts';
import type { Prose } from './desk-stage-model.ts';
import type { NotesModel } from './notes-model.ts';
import { acceptedText, historyLines, type HistoryLine, type RecordAround } from './record-page.ts';
import type { RecordSteps } from './records-page.ts';
import { itemUrl } from './work-views.ts';
import type { Waits } from './waits.ts';

/** What heads a row in the rail: a record's seal, an item's ring, or an icon. */
export type RailMark = { readonly seal: DecisionStatus } | { readonly ring: RecordItem['class'] } | { readonly icon: 'diagram' | 'warn' | 'check' };

/** One linked thing in the rail: its mark, its title, and its key under it. A key with a space in it is a place, not a link. */
export interface RailRow {
  readonly href: string;
  readonly mark: RailMark;
  readonly key: string;
  readonly title: string;
  readonly note?: string;
}

/** A titled list of linked things; `extra` is a line under it, `none` what an empty one says. */
export interface RailList {
  readonly id: string;
  readonly title: string;
  readonly rows: readonly RailRow[];
  readonly extra?: string;
  readonly none?: string;
}

/** A property's value. */
export type PropValue =
  | { readonly text: string; readonly seal?: DecisionStatus }
  | { readonly at: string; readonly day: string }
  | { readonly people: readonly Who[] }
  | { readonly none: string }
  | { readonly accepted: { readonly by?: Who; readonly via?: string; readonly title: string } }
  | { readonly id: { readonly ref: string; readonly machine: string; readonly was?: string } };

/** A pending revision's diff, line by line, each added, removed, or kept. */
export type DiffLine = { readonly add: string } | { readonly del: string } | { readonly same: string };

/** The line under the title when the record no longer simply holds, or what it waits for when the reader does not rule it. */
export type RecordBanner = { readonly superseded: { readonly ref: string; readonly href: string; readonly title: string } } | { readonly text: string; readonly diff?: readonly DiffLine[] };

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
  readonly pill: { readonly text: string; readonly tone: '' | 'ok' | 'warn' };
  readonly category: string;
  readonly day: string;
  readonly rulers?: string;
  /** What waits on the reader, when it is nothing (VAN-0014 point 10); a record they rule asks it at the top. */
  readonly waits?: Waits;
  readonly banner?: RecordBanner;
  readonly ruling?: RecordRuling;
  /** What it asks the person it waits on, while it waits (VAN-0024). */
  readonly ask?: RecordAskView;
  /** What it decides: the decision's lead sentence, or the whole decision when it has none. */
  readonly lead: Prose;
  /** What the picture draws: the records it leans on, and the boxes and views that use it. */
  readonly connects: { readonly leans: readonly RailRow[]; readonly used: readonly RailRow[] };
  readonly context: Prose;
  readonly decision?: Prose;
  /** What its person said, which the Decision rests on (VAN-0015): what they decided, as the hub wrote it for every reader, and word for word only for those who decided it (VAN-0030). */
  readonly said?: { readonly words: readonly string[]; readonly exact?: readonly string[] };
  /** The open challenges to its Decision (VAN-0015): each a better way an agent found, waiting on its rulers. */
  readonly challenges?: readonly { readonly href: string; readonly name: string; readonly passage: string; readonly better: string; readonly reason: string; readonly note: string }[];
  /** What the writing agent worked out, which binds nobody, and why nobody has run it yet. */
  readonly design?: { readonly body: Prose; readonly unproven?: string };
  readonly consequences: Prose;
  readonly alternatives: readonly { readonly option: string; readonly body: Prose }[];
  readonly changes?: { readonly title: string; readonly said?: string; readonly standard?: string; readonly line?: { readonly binding: string; readonly text: string; readonly add: boolean; readonly binds: string; readonly reach?: string }; readonly work: readonly RailRow[] };
  readonly rails: readonly RailList[];
  readonly props: readonly (readonly [string, PropValue])[];
  readonly history: readonly HistoryLine[];
  readonly notes: NotesModel;
  /** Where it sits in its list, for J and K. */
  readonly steps?: RecordSteps;
}

const stubRow = (ws: string, s: DecisionStub, note?: string): RailRow => ({ href: recordUrl(ws, s.ref), mark: { seal: s.status }, key: s.ref, title: s.title, ...(note ? { note } : {}) });

/** How a record stands toward a rule it inherits, in words. */
const STANCE_WORDS: Record<Decision['inherits'][number]['stance'], string> = { builds: 'builds on this rule', refines: 'makes this rule stricter', departs: 'an exception to this rule' };

/** What the record stands on: what it supersedes, the lines it inherits, and the records it names as related. */
function buildsOn(d: Decision): RailRow[] {
  const rows = [...(d.supersedes ? [stubRow(d.workspace, d.supersedes, 'supersedes')] : []), ...d.inherits.map((x) => stubRow(d.workspace, x.line, STANCE_WORDS[x.stance])), ...d.related.map((s) => stubRow(d.workspace, s))];
  const seen = new Set<string>([d.ref]);
  return rows.filter((r) => !seen.has(r.key) && seen.add(r.key));
}

/** Who cites it: records that refine, depart from, or name it, then the documents whose boxes and pages cite it. */
function citedBy(d: Decision, b: Backlinks): RailRow[] {
  const typed = [...d.refinedBy.map((s) => stubRow(d.workspace, s, 'refines it')), ...d.departedBy.map((s) => stubRow(d.workspace, s, 'an exception to it'))];
  const records = b.records.map((r): RailRow => ({ href: r.url, mark: { seal: r.status }, key: r.ref, title: r.title }));
  const docs = b.documents.map((x): RailRow => ({ href: x.url, mark: { icon: 'diagram' }, key: x.workspace, title: x.documentName, note: `${x.places.length} ${x.places.length === 1 ? 'place' : 'places'}` }));
  const seen = new Set<string>();
  return [...typed, ...records, ...docs].filter((r) => !seen.has(r.href) && seen.add(r.href));
}

/** The properties, one per line: what a reader asks about a record before reading it. */
function props(d: Decision, who: RecordAround['who']): [string, PropValue][] {
  const proposed = d.status === 'proposed';
  return [
    ['Status', { text: STATUS_LABEL[d.status], seal: d.status }],
    ['Category', { text: d.categoryName }],
    ...(d.decidedOn && !proposed ? [['Decided', { at: d.decidedOn, day: calendarDay(d.decidedOn) }] as [string, PropValue]] : []),
    ['Updated', { at: d.updatedOn, day: calendarDay(d.updatedOn) }],
    ...(d.owner && !proposed ? [['Owner', { people: [who(d.owner)] }] as [string, PropValue]] : []),
    ...(d.deciders.length && !proposed ? [['Decided by', { people: d.deciders.map(who) }] as [string, PropValue]] : []),
    ...(d.waitsOn ? [] : proposed && d.owner ? [['Decides it', { people: [who(d.owner)] }] as [string, PropValue]] : proposed && d.deciders.length ? [['Decides it', { people: d.deciders.map(who) }] as [string, PropValue]] : []),
    ...(d.authors.length ? [[proposed ? 'Proposed by' : 'Written by', { people: d.authors.map(who) }] as [string, PropValue]] : []),
    ...(d.accepted ? [['Accepted by', { accepted: { ...(d.accepted.by ? { by: userWho(d.accepted.userId, d.accepted.by) } : {}), ...(d.accepted.via ? { via: d.accepted.via } : {}), title: acceptedText(d.accepted) } }] as [string, PropValue]] : []),
    ...(d.waitsOn ? [['Waiting for', d.waitsOn.rulers.length ? { people: d.waitsOn.rulers.map(who) } : { none: 'Nobody yet' }] as [string, PropValue]] : []),
    ...(d.waitsOn && d.waitsOn.needs > 1 ? [['Approvals', { text: `${d.waitsOn.approvals.length} of ${d.waitsOn.needs}${d.waitsOn.approvals.length ? `: ${d.waitsOn.approvals.map((a) => (a.for ? `${a.by} for ${a.for}` : a.by)).join(', ')}` : ''}` }] as [string, PropValue]] : []),
    ['ID', { id: { ref: d.ref, machine: d.machineRef, ...(d.aliases.length ? { was: `was ${d.aliases.join(', ')}` } : {}) } }],
  ];
}

/** A diff's lines as a page draws them. */
export const diffLines = (lines: readonly string[]): DiffLine[] => lines.map((l) => (l.startsWith('+ ') ? { add: l } : l.startsWith('- ') ? { del: l } : { same: l }));
const diffOf = (d: Decision): DiffLine[] => diffLines(d.revision!.diff);

/** Who proposes the pending revision and why (VAN-3087). */
function revisionSaid(d: Decision): string {
  const r = d.revision!;
  return `${r.by ?? 'Someone no longer here'}${r.via ? ` through ${r.via}` : ''} proposes a revision of ${r.fields.join(', ')}: ${r.why}.`;
}

/**
 * Who rules the record as the page draws it. A revision that clashes with the record as it reads now waits on its
 * proposer alone (VAN-3087): they see their own card, and nobody else, an admin among them, is offered a ruling.
 */
const rulingAs = (d: Decision, ruling: RulingAs): RulingAs => (d.status === 'accepted' && d.revision?.clash ? d.revision.mine : ruling);

function banner(d: Decision, ruling: RulingAs): RecordBanner | undefined {
  if (d.status === 'superseded' && d.supersededBy) return { superseded: { ref: d.supersededBy.ref, href: recordUrl(d.workspace, d.supersededBy.ref), title: d.supersededBy.title } };
  if (d.status === 'deprecated') return { text: 'Deprecated: this decision no longer applies.' };
  if (d.status === 'declined') return { text: 'Declined. See the history for why.' };
  if (ruling) return undefined;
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
  if (d.status === 'accepted' && d.revision) return { bold: 'You decide this revision.', what: `${revisionSaid(d)}${d.revision.moved ? ' The record changed since. The lines below are the revision on the record as it reads now.' : ''} Accept to apply it. Decline to keep the record as it is.${ruling === 'admin' ? ' As an admin, you decide for them. The history will show an admin did.' : ''}`, forOwner: ruling === 'admin', diff: diffOf(d) };
  if (ruling === 'admin') return { what: `Waiting for ${d.promotion?.owner ?? (d.waitsOn?.rulers.length ? d.waitsOn.rulers.join(', ') : (d.owner ?? 'its decision makers'))}. As an admin, you can ${d.promotion ? `accept or decline its move to ${d.promotion.to}` : 'accept or decline it'} for them. The history will show an admin did.`, forOwner: true };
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

/** What waits on the reader here: nothing, unless they rule it, which the card or the ruling at the top asks. */
function waitsHere(d: Decision, ruled: boolean): Waits | undefined {
  if (ruled) return undefined;
  return { ask: false, text: d.status === 'accepted' ? 'This is decided. Nothing here waits on you.' : 'Nothing here waits on you.' };
}

/** What the record changes in the standard: the line it adds when accepted, or the line it holds now, who it binds, and the work it drives. */
function changesOf(d: Decision, standard: string, work: readonly RailRow[]): RecordView['changes'] {
  const x = d.position;
  if (!x && !work.length) return undefined;
  return {
    title: d.status === 'proposed' ? 'What changes if you accept' : 'What it changes',
    ...(x ? (d.status === 'proposed' || d.status === 'accepted' ? { said: 'Adds a rule to', standard } : { said: 'It added a rule to the standard.' }) : {}),
    ...(x ? { line: { binding: x.binding, text: x.line, add: d.status === 'proposed', binds: bindsWords(x.binds, x.binding, !!x.locked), ...(d.reach ? { reach: `It ${d.reach}.` } : {}) } } : {}),
    work,
  };
}

const prose = (html: string): Prose => ({ html });

/** The ask while the record waits as proposed; an admin's answer rules for the person it waits on (VAN-3073). */
function askOfView(d: Decision, ruling: RulingAs): RecordAskView | undefined {
  if (!d.ask || d.status !== 'proposed' || d.promotion) return undefined;
  const card = askCard({ ref: d.ref, ask: d.ask }, d.waitsOn?.suggested ? `${d.waitsOn.suggested.by} picks ${d.waitsOn.suggested.ruling === 'accept' ? 'accepting it' : 'declining it'}: ${d.waitsOn.suggested.note}` : undefined);
  return { card: ruling === 'admin' ? { ...card, api: `${card.api}?forOwner=true` } : card, answers: !!ruling };
}

/** One record's page; `ruling` says the reader is a person it waits on, and `around` is what the hub keeps beside it. */
export function recordView(d: Decision, ws: AccessibleWorkspace, links: KeyLinks, cited: Backlinks, rules: RulingAs, around: RecordAround, steps?: RecordSteps): RecordView {
  const ruling = rulingAs(d, rules);
  const { lead, rest } = splitDecision(d.decision);
  const work = around.items.map((i): RailRow => ({ href: itemUrl(i.workspace, i.key), mark: { ring: i.class }, key: i.key, title: i.title, note: i.stateText }));
  const governs = d.governs.map((g): RailRow => ({ href: `/w/${encodeURIComponent(g.workspace)}/${encodeURIComponent(g.document)}${g.view ? `#${encodeURIComponent(g.view)}` : ''}`, mark: { icon: 'diagram' }, key: g.box ? `box ${g.box}` : `view ${g.view ?? ''}`, title: g.documentName }));
  const shaken = (around.shaken?.items ?? []).map((s): RailRow => ({ href: s.url, mark: { icon: 'warn' }, key: s.key, title: s.title }));
  const hiddenWork = around.shaken?.hidden ? ` ${around.shaken.hidden} more in places you cannot open.` : '';
  const under = (around.work?.items ?? []).map((i): RailRow => ({ href: i.url, mark: { icon: i.fate === 'stays' ? 'check' : 'warn' }, key: i.key, title: i.title, note: FATE_TEXT[i.fate] }));
  const hiddenUnder = around.work?.hidden ? `${around.work.hidden} more in places you cannot open.` : '';
  const rails: RailList[] = [
    ...(under.length || hiddenUnder ? [{ id: 'rl-shake', title: 'What Accept does to open work', rows: under, ...(hiddenUnder ? { extra: hiddenUnder } : {}) }] : []),
    ...(shaken.length || hiddenWork ? [{ id: 'rl-shake', title: 'Approved work this moves', rows: shaken, extra: `Accepting it puts this work out of date. Each owner then says it still holds, or sends it back to be shaped.${hiddenWork}` }] : []),
    { id: 'rl-by', title: 'Cited by', rows: citedBy(d, cited), ...(cited.hidden ? { extra: `${cited.hidden} more in places you cannot open.` } : {}), none: 'Nothing cites it yet.' },
  ];
  const ask = askOfView(d, ruling);
  // The question card is the ruling when the record asks one; a revision or a record with no ask keeps Accept and Decline.
  const r = ask?.answers ? undefined : rulingOf(d, ruling);
  const b = banner(d, ruling);
  const c = changesOf(d, `/w/${encodeURIComponent(ws.slug)}/standard`, work);
  const waits = waitsHere(d, !!r || !!ask?.answers);
  return {
    ref: d.ref,
    href: recordUrl(d.workspace, d.ref),
    title: d.title,
    status: d.status,
    pill: d.status === 'proposed' && ruling ? { text: 'Proposed, needs your approval', tone: 'warn' } : { text: STATUS_LABEL[d.status], tone: d.status === 'proposed' ? 'warn' : d.status === 'accepted' ? 'ok' : '' },
    category: d.categoryName,
    day: d.status === 'proposed' ? `Updated ${shortDay(d.updatedOn)}` : d.decidedOn ? `Decided ${calendarDay(d.decidedOn)}` : '',
    ...(d.status === 'proposed' && d.waitsOn ? { rulers: `Approvers: ${d.waitsOn.rulers.length ? d.waitsOn.rulers.map(named).join(', ') : 'nobody yet'}, ${d.waitsOn.approvals.length} of ${d.waitsOn.needs}` } : {}),
    ...(b ? { banner: b } : {}),
    ...(waits ? { waits } : {}),
    ...(r ? { ruling: r } : {}),
    ...(ask ? { ask } : {}),
    // The lead heads the page, so the decision's text starts after it: the page says it once, and never cut short.
    lead: prose(lead ? keyedHtml(lead, links) : bodyHtml(`${d.id}-d`, d.decision, links)),
    connects: { leans: buildsOn(d), used: governs },
    context: prose(bodyHtml(`${d.id}-c`, d.context, links)),
    ...(lead && rest.trim() ? { decision: prose(bodyHtml(`${d.id}-d`, rest, links)) } : {}),
    ...(d.words.some((w) => w) || d.said.length ? { said: { words: d.words.filter((w) => w), ...(d.said.length ? { exact: d.said } : {}) } } : {}),
    ...(d.challenges.length ? { challenges: d.challenges.map((c) => ({ href: `/conflicts/${c.number}`, name: `Challenge ${c.number}`, passage: c.passage, better: c.by ? `Replace this record with ${c.by.ref}, ${c.by.title}.` : (c.better ?? ''), reason: c.reason, note: `Filed ${calendarDay(c.filed)}. ${c.changes ? `It changes ${c.changes} passages of this record, this one first. ` : ''}${c.declined ? 'Its rulers declined this change; a better one is owed.' : 'Waits on its rulers. The record stands until they rule.'}` })) } : {}),
    ...(d.design.trim() ? { design: { body: prose(bodyHtml(`${d.id}-g`, d.design, links)), ...(d.unproven ? { unproven: `Unproven: ${d.unproven}. No record builds on it until then.` } : {}) } } : {}),
    consequences: prose(bodyHtml(`${d.id}-q`, d.consequences, links)),
    alternatives: d.alternatives.map((a) => ({ option: a.option, body: prose(bodyHtml(`${d.id}-alt`, a.rejected, links)) })),
    ...(c ? { changes: c } : {}),
    rails,
    props: props(d, around.who),
    history: historyLines(around.revisions),
    notes: around.notes,
    ...(steps ? { steps } : {}),
  };
}
