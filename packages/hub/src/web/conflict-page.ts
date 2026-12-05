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
import { bodyHtml } from './decisions-page.ts';
import { fixCards, fixHeadline, type FixCard, type FixPart, type FixView } from './conflict-fix.ts';
import type { Prose } from './desk-stage-model.ts';

export interface ConflictView extends FixView {
  readonly rulers: readonly string[];
  /** Whether the reader settles it. */
  readonly rules: boolean;
}

const STATE_WORDS: Record<ConflictRow['state'], string> = { open: 'Open', ruled: 'Settled', settled: 'Settled', dismissed: 'Not a conflict' };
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
  | {
      readonly api: string;
      /** Use the fix, with its words; absent when there is no fresh fix to use. */
      readonly accept?: string;
      /** Decline the fix, with its button's words and what its note asks. */
      readonly decline?: { readonly label: string; readonly ask: string };
      /** Rule it not a conflict, with a note. */
      readonly notConflict: boolean;
      /** Say an agent can suggest a different fix. */
      readonly other: boolean;
    };

export interface ConflictPage {
  readonly eyebrow: string;
  readonly headline: readonly FixPart[];
  readonly sure: ConflictPick['confidence'] | null;
  readonly filed: { readonly day: string; readonly by?: string };
  readonly outcome?: ConflictOutcome;
  readonly fixTitle: string;
  readonly cards: readonly FixCard[];
  readonly sections: readonly { readonly title: string; readonly prose: Prose; readonly against?: true }[];
  readonly dock?: ConflictDock;
}

function outcome(c: ConflictRow): ConflictOutcome | undefined {
  const when = c.ruled_at ? dayOf(c.ruled_at) : 'a day not recorded';
  const who = { ...(c.ruled_by ? { by: c.ruled_by } : {}), ...(c.note ? { note: c.note } : {}) };
  if (c.state === 'dismissed') return { declined: false, text: `Ruled not a conflict on ${when}${c.ruled_by ? ' by' : ''}`, ...who, tail: 'It will not come up again.' };
  if (c.state !== 'open') return { declined: false, text: `Settled on ${when}: ${SETTLED_WORDS[c.ruling ?? ''] ?? 'the suggested fix was used'}${c.ruled_by ? ' by' : ''}`, ...who };
  if (c.ruling === 'declined') return { declined: true, text: 'The fix below was declined:', ...(c.note ? { note: c.note } : {}), tail: 'An agent suggests a better one next.' };
  return undefined;
}

function dock(v: ConflictView): ConflictDock | undefined {
  const c = v.c;
  if (c.state !== 'open') return undefined;
  if (!v.rules) return { waits: `Only the people who approve ${v.records.map((r) => refOf(r.row)).join(' and ')} settle it:`, people: v.rulers };
  const fresh = c.ruling !== 'declined' && !!c.pick;
  const none = c.pick?.way === 'none';
  return {
    api: `/api/v1/conflicts/${c.number}/rule`,
    ...(fresh ? { accept: none ? 'Close: not a conflict' : 'Use this fix', decline: none ? { label: 'They do clash', ask: 'Why they clash, for the next fix' } : { label: 'Decline', ask: 'What is wrong with this fix?' } } : {}),
    notConflict: !(fresh && none),
    other: !none,
  };
}

export function conflictPage(v: ConflictView): ConflictPage {
  const c = v.c;
  const pick = c.pick;
  const sec = (title: string, id: string, md: string, against?: true) => ({ title, prose: { html: bodyHtml(`cf-${c.number}-${id}`, md, v.links) }, ...(against ? { against } : {}) });
  const out = outcome(c);
  const docked = dock(v);
  return {
    eyebrow: `Conflict ${c.number}, ${STATE_WORDS[c.state].toLowerCase()}${c.state === 'open' && v.rules ? ', waits on you' : ''}`,
    headline: fixHeadline(v),
    sure: pick?.confidence ?? null,
    filed: { day: dayOf(c.filed_at), ...(c.filed_by ? { by: c.filed_by } : {}) },
    ...(out ? { outcome: out } : {}),
    fixTitle: pick?.way === 'none' || !pick ? 'What each says' : c.ruling === 'declined' ? 'The fix you declined' : 'The fix',
    cards: fixCards(v),
    sections: [
      sec(pick?.way === 'none' ? 'Why they seem to clash' : 'Why they clash', 'why', c.why),
      ...(pick?.reason ? [sec(pick.way === 'none' ? 'Why it may not be a conflict' : 'What the fix keeps', 'pick', pick.reason)] : []),
      ...(c.evidence ? [sec('Evidence', 'ev', c.evidence)] : []),
      ...(c.against ? [sec('The case against', 'ag', c.against, true)] : []),
    ],
    ...(docked ? { dock: docked } : {}),
  };
}
