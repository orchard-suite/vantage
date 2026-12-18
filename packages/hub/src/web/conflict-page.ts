/**
 * One conflict between records, as a ruling to read (VAN-3072): a headline
 * that says the suggested fix, the records with the change shown in place,
 * then why they clash, what the fix keeps, the evidence, and the case
 * against. The ruling sits docked at the foot of the screen: a person who
 * rules every record settles it there in one act; everyone else reads who
 * it waits on. An agent reads the same conflict as text at `conflicts/<n>`.
 * The fix's headline and cards are the models the Desk's stage shows too.
 */
import type { ConflictPick, ConflictRow } from '../standards/repo.ts';
import { refOf } from '../decisions/repo.ts';
import { dayOf } from '../day.ts';
import { recordUrl } from '../decisions/read.ts';
import { bodyHtml } from './decisions-page.ts';
import { fixAlso, fixCards, fixHeadline, type FixAlso, type FixCard, type FixPart, type FixView } from './conflict-fix.ts';
import { isChallenge } from '../conflicts/challenge.ts';
import { BY_AGENT } from '../conflicts/settle.ts';
import { REPLACED } from '../conflicts/replaced.ts';
import type { Prose } from './desk-stage-model.ts';

export interface ConflictView extends FixView {
  readonly rulers: readonly string[];
  /** Whether the reader settles it. */
  readonly rules: boolean;
  /** For a challenge: how many other open challenges wait on the same record. */
  readonly others?: number;
}

const STATE_WORDS: Record<ConflictRow['state'], string> = { open: 'Open', ruled: 'Settled', settled: 'Settled', dismissed: 'Not a conflict' };
const CLOSED_WORDS = 'closed by itself';
const SETTLED_WORDS: Record<string, string> = { amend: 'one record was changed to agree', blend: 'the records were merged into one', none: 'ruled not a conflict' };

/** What happened to a conflict that is closed, or to its last fix: words, who ruled, their note, and what follows. */
export interface ConflictOutcome {
  readonly declined: boolean;
  readonly text: string;
  readonly by?: string;
  readonly note?: string;
  readonly tail?: string;
}

/** The ruling, docked: who it waits on, or the acts for a person who rules every record. */
export type ConflictDock =
  | { readonly waits: string; readonly people: readonly string[] }
  /** A fix an agent made alone, which its ruler takes back in one act. */
  | { readonly api: string; readonly undo: string; readonly says: string }
  | {
      readonly api: string;
      /** Use the fix, with its words; absent when there is no fresh fix to use. */
      readonly accept?: string;
      /** For a challenge read with the others to its record: this one alone, in the words of its button. The acts above then rule them all. */
      readonly alone?: string;
      /** How many challenges the acts rule, when more than this one. */
      readonly all?: number;
      /** Decline the fix, with its button's words and what its note asks. */
      readonly decline?: { readonly label: string; readonly ask: string };
      /** Rule it not a conflict, with a note. */
      readonly notConflict: boolean;
      /** That ruling's own words, where they differ: for a challenge, that the record stands. `optional` says it needs no words. */
      readonly none?: { readonly label: string; readonly ask: string; readonly optional?: true };
      /** Say an agent can suggest a different fix. */
      readonly other: boolean;
    };

export interface ConflictPage {
  readonly eyebrow: string;
  readonly headline: readonly FixPart[];
  readonly sure: ConflictPick['confidence'] | null;
  readonly filed: { readonly day: string; readonly by?: string };
  /** For a challenge: the other challenges that wait on its record, on the record's page. */
  readonly more?: { readonly text: string; readonly href: string };
  readonly outcome?: ConflictOutcome;
  readonly fixTitle: string;
  readonly cards: readonly FixCard[];
  /** The other challenges to the record that one ruling takes with this one. */
  readonly also?: readonly FixAlso[];
  readonly sections: readonly { readonly title: string; readonly prose: Prose; readonly against?: true }[];
  readonly dock?: ConflictDock;
}

function outcome(c: ConflictRow): ConflictOutcome | undefined {
  const when = c.ruled_at ? dayOf(c.ruled_at) : 'a day not recorded';
  const who = { ...(c.ruled_by ? { by: c.ruled_by } : {}), ...(c.note ? { note: c.note } : {}) };
  const one = isChallenge(c);
  if (c.state === 'dismissed') return { declined: false, text: `${one ? 'Ruled that the record stands' : 'Ruled not a conflict'} on ${when}${c.ruled_by ? ' by' : ''}`, ...who, tail: one ? 'The same challenge will not come up again.' : 'It will not come up again.' };
  // The hub closed it: a record of it was replaced, so nothing of it was left to rule on.
  if (c.ruling === REPLACED) return { declined: false, text: `Closed by itself on ${when}.`, ...(c.note ? { note: c.note } : {}), tail: 'Nobody had to rule on it.' };
  if (c.state !== 'open') return { declined: false, text: `Settled on ${when}: ${one ? (c.ruling === 'blend' ? 'the record was replaced' : 'the record was changed to the better way') : (SETTLED_WORDS[c.ruling ?? ''] ?? 'the suggested fix was used')}${c.ruled_by ? ' by' : ''}`, ...who };
  if (c.ruling === 'declined') return { declined: true, text: `The ${one ? 'change' : 'fix'} below was declined:`, ...(c.note ? { note: c.note } : {}), tail: 'An agent suggests a better one next.' };
  return undefined;
}

function dock(v: ConflictView): ConflictDock | undefined {
  const c = v.c;
  if (c.state !== 'open') {
    if (!v.rules || c.ruled_by !== BY_AGENT) return undefined;
    const closed = c.state === 'dismissed';
    return { api: `/api/v1/conflicts/${c.number}/rule`, undo: closed ? 'Open it again' : 'Undo this fix', says: closed ? 'An agent closed this by itself, because it was sure. If they do clash, open it again.' : 'An agent made this fix by itself, because it was sure. Undo puts the old words back and opens the conflict again.' };
  }
  if (!v.rules) return { waits: `Only the people who approve ${v.records.map((r) => refOf(r.row)).join(' and ')} ${isChallenge(c) ? 'rule on it' : 'settle it'}:`, people: v.rulers };
  const fresh = c.ruling !== 'declined' && !!c.pick;
  const none = c.pick?.way === 'none';
  const one = isChallenge(c);
  // Read with the other challenges to its record, one ruling takes every better way; this one alone stays a press away.
  const all = v.together?.length ? v.together.length + 1 : 0;
  return {
    api: `/api/v1/conflicts/${c.number}/rule`,
    ...(all ? { all, alone: 'Only this change' } : {}),
    ...(fresh ? { accept: none ? 'Close: not a conflict' : one ? (all ? `Change the record: all ${all}` : 'Change the record') : 'Use this fix', decline: none ? { label: 'They do clash', ask: 'Why they clash, for the next fix' } : { label: 'Decline', ask: one ? 'What is wrong with this change?' : 'What is wrong with this fix?' } } : {}),
    notConflict: !(fresh && none),
    ...(one ? { none: { label: all ? `It stands: all ${all}` : 'It stands', ask: 'Why does the record stand? With no words, the case below for keeping it is the reason agents read.', optional: true as const } } : {}),
    other: !none,
  };
}

export function conflictPage(v: ConflictView): ConflictPage {
  const c = v.c;
  const pick = c.pick;
  const sec = (title: string, id: string, md: string, against?: true) => ({ title, prose: { html: bodyHtml(`cf-${c.number}-${id}`, md, v.links) }, ...(against ? { against } : {}) });
  const out = outcome(c);
  const docked = dock(v);
  const one = isChallenge(c);
  // Who found it: the agent that filed it, else the person it was filed for.
  const by = c.filed_agent ?? c.filed_by;
  return {
    eyebrow: `${one ? 'Challenge' : 'Conflict'} ${c.number}, ${(c.ruling === REPLACED ? CLOSED_WORDS : one && c.state === 'dismissed' ? 'the record stands' : STATE_WORDS[c.state]).toLowerCase()}${c.state === 'open' && v.rules ? ', waits on you' : ''}`,
    ...(one && v.others && !v.together?.length && v.records[0] ? { more: { text: `${v.others} more ${v.others === 1 ? 'challenge waits' : 'challenges wait'} on this record`, href: `${recordUrl(v.records[0].workspace, refOf(v.records[0].row))}#rc-challenges` } } : {}),
    headline: fixHeadline(v),
    sure: pick?.confidence ?? null,
    filed: { day: dayOf(c.filed_at), ...(by ? { by } : {}) },
    ...(out ? { outcome: out } : {}),
    fixTitle: pick?.way === 'none' || !pick ? 'What each says' : one ? (c.ruling === 'declined' ? 'The change you declined' : 'The better way') : c.ruling === 'declined' ? 'The fix you declined' : 'The fix',
    cards: fixCards(v),
    ...(v.together?.length ? { also: fixAlso(v) } : {}),
    sections: [
      sec(one ? 'What is wrong with the record' : pick?.way === 'none' ? 'Why they seem to clash' : 'Why they clash', 'why', c.why),
      ...(pick?.reason ? [sec(one ? 'Why this way is better' : pick.way === 'none' ? 'Why it may not be a conflict' : 'What the fix keeps', 'pick', pick.reason)] : []),
      ...(c.evidence ? [sec('Evidence', 'ev', c.evidence)] : []),
      ...(c.against ? [sec('The case against', 'ag', c.against, true)] : []),
    ],
    ...(docked ? { dock: docked } : {}),
  };
}
