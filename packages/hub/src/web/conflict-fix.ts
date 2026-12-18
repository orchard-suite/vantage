/**
 * A conflict's suggested fix, drawn the one way the conflict page and the
 * Desk's stage both show it (VAN-3072, VAN-5017): a headline that says the
 * fix, and each record as a card, as models the app draws. An amendment shows struck and inserted in
 * the changed record's own words, in the block of its text that holds them;
 * the record that stands, and every side of a merge or a clash with no fix,
 * shows the passages that clash.
 */
import type { KeyLinks } from '@vantage/model';
import type { ConflictRow, ConflictSwap } from '../standards/repo.ts';
import type { PlacedRow } from '../decisions/repo.ts';
import { refOf } from '../decisions/repo.ts';
import { recordUrl } from '../decisions/read.ts';
import { REPLACED } from '../conflicts/replaced.ts';
import { fieldHolding, SWAP_FIELDS, swapsOf, type SwapField } from '../conflicts/swaps.ts';
import { STATUS_LABEL, type DecisionStatus } from '../decisions/types.ts';
import type { Prose } from './desk-stage-model.ts';
import { bodyHtml, keyedHtml } from './decisions-page.ts';

export interface Placed {
  readonly row: PlacedRow;
  readonly workspace: string;
}

/** What a fix needs: the conflict, its records in order, the merged record a blend names, and the links its text cites. */
export interface FixView {
  readonly c: ConflictRow;
  readonly records: readonly Placed[];
  readonly by?: Placed;
  readonly links: KeyLinks;
  /** For a challenge its ruler reads with the rest: the other open challenges to the same record, oldest first, which one ruling takes with it (VAN-0015 point 4). */
  readonly together?: readonly ConflictRow[];
}

/** One other challenge a ruling takes with it: its name, its page, and why its way is better, in a line. */
export interface FixAlso {
  readonly name: string;
  readonly href: string;
  readonly why: string;
}

/** The other challenges the view's ruling takes with it, each a link to rule it alone. */
export const fixAlso = (v: FixView): readonly FixAlso[] =>
  (v.together ?? []).map((c) => ({ name: `Challenge ${c.number}`, href: `/conflicts/${c.number}`, why: (c.pick?.reason ?? '').split('\n').find((l) => l.trim())?.replace(/[*_`]/g, '').trim() ?? '' }));

/** Every passage the view's ruling would swap: its own pick's, then those of the challenges it takes with it. */
export const viewSwaps = (v: FixView): readonly ConflictSwap[] => [v.c, ...(v.together ?? [])].flatMap((c) => (c.pick?.way === 'amend' ? swapsOf(c.pick) : []));


/** A part of the headline: words, or a record's key the app draws as its chip. */
export type FixPart = string | { readonly k: string; readonly href: string };

export type FixRole = 'changes' | 'stands' | 'replaced' | 'new';

/** What a card holds under its title: the change in place, the passages that clash, or a merged record's text. */
export type FixBody =
  | { readonly kind: 'redline'; readonly field?: string; readonly moved?: string; readonly prose: Prose }
  | { readonly kind: 'quotes'; readonly quotes: readonly Prose[] }
  | { readonly kind: 'new'; readonly prose: Prose };

/** One record of a fix, as a card. */
export interface FixCard {
  readonly key: string;
  readonly href: string;
  readonly status: DecisionStatus;
  readonly title: string;
  /** "Accepted 2026-03-02", or the status alone. */
  readonly day: string;
  readonly role?: { readonly kind: FixRole; readonly words: string };
  readonly body: FixBody;
  /** The record's whole decision, folded; a new record has none. */
  readonly whole?: Prose;
}

const chip = (r: Placed): FixPart => ({ k: refOf(r.row), href: recordUrl(r.workspace, refOf(r.row)) });
const byId = (v: FixView, id: string | undefined): Placed | undefined => v.records.find((r) => r.row.id === id);
/** A list of parts as a sentence: "A and B", "A, B, and C". */
const andList = (all: readonly FixPart[]): FixPart[] => all.flatMap((x, i) => (i === 0 ? [x] : [all.length > 2 ? (i === all.length - 1 ? ', and ' : ', ') : ' and ', x]));

/** The headline: what the fix does, to which records. */
export function fixHeadline(v: FixView): readonly FixPart[] {
  const pick = v.c.pick;
  const both = andList(v.records.map(chip));
  // A challenge to one record: the better way an agent found.
  if (v.records.length === 1 && pick?.way === 'amend') return ['Change ', chip(v.records[0]!), v.together?.length ? ` to ${v.together.length + 1} better ways` : ' to a better way'];
  if (v.records.length === 1 && pick?.way === 'blend') return ['Replace ', chip(v.records[0]!), ' with ', v.by ? chip(v.by) : 'a new record'];
  if (pick?.way === 'amend') {
    const amend = byId(v, pick.amend);
    const keep = byId(v, pick.keep);
    if (amend && keep) return ['Change ', chip(amend), ' so it agrees with ', chip(keep)];
  }
  if (pick?.way === 'blend') return ['Merge ', ...both, ' into ', v.by ? chip(v.by) : 'one new record'];
  if (pick?.way === 'none') return [...both, ' may not clash at all'];
  return [...both, ' clash'];
}

const ROLE_WORDS: Record<FixRole, string> = { changes: 'changes', stands: 'stands', replaced: 'is replaced', new: 'new record' };
const ROLE_DONE: Record<FixRole, string> = { changes: 'changed', stands: 'stood', replaced: 'replaced', new: 'new record' };

const FIELD_WORDS = { decision: 'decision', context: 'context', consequences: 'consequences' } as const;
/** A word no record holds, swapped in before the markdown renders and swapped for the redline after. */
const SWAP = 'VTCONFLICTSWAP';

/**
 * The blocks of the changed record's text that hold the old words, with each
 * passage struck and its new words inserted (once settled, the blocks that
 * hold the new ones); a passage its text no longer holds, because the record
 * moved since the pick, stands alone under a line that says so.
 */
function redline(v: FixView, r: Placed, swaps: readonly ConflictSwap[]): FixBody {
  const text: Record<SwapField, string> = { decision: r.row.decision, context: r.row.context, consequences: r.row.consequences };
  const marks = swaps.map((s, i) => ({ token: `${SWAP}${i}X`, html: `<del>${keyedHtml(s.old, v.links)}</del> <ins>${keyedHtml(s.new, v.links)}</ins>`, old: s.old, new: s.new }));
  const fields = new Set<SwapField>();
  const loose: string[] = [];
  for (const m of marks) {
    // Open, the record still says the old words; settled, it says the new ones.
    const said = fieldHolding(text, m.old) ? m.old : m.new;
    const field = fieldHolding(text, said);
    if (!field) loose.push(m.html);
    else {
      text[field] = text[field].replace(said, () => m.token);
      fields.add(field);
    }
  }
  const moved = loose.length ? { moved: `${refOf(r.row)} changed since the fix was suggested, so ${fields.size ? 'some of its words' : 'its words'} before and after stand alone here.` } : {};
  if (!fields.size) return { kind: 'redline', ...moved, prose: { html: loose.join('<br>') } };
  const blocks = SWAP_FIELDS.filter((f) => fields.has(f)).flatMap((f) => text[f].split(/\n{2,}/).filter((b) => marks.some((m) => b.includes(m.token))));
  const html = marks.reduce((h, m) => h.replace(m.token, () => m.html), bodyHtml(`cf-${v.c.number}-fix`, blocks.join('\n\n'), v.links));
  const [only] = [...fields];
  return { kind: 'redline', ...(fields.size === 1 && only ? { field: FIELD_WORDS[only] } : {}), ...moved, prose: { html: loose.length ? `${html}${loose.map((l) => `<p>${l}</p>`).join('')}` : html } };
}

function card(v: FixView, r: Placed, role: FixRole | undefined, body: FixBody): FixCard {
  const key = refOf(r.row);
  return {
    key,
    href: recordUrl(r.workspace, key),
    status: r.row.status,
    title: r.row.title,
    day: r.row.decided_on ? `${STATUS_LABEL[r.row.status]} ${r.row.decided_on}` : STATUS_LABEL[r.row.status],
    // A clash the hub closed because a record no longer stands changed nothing: its cards name no part played.
    ...(role && v.c.ruling !== REPLACED ? { role: { kind: role, words: (v.c.state === 'open' ? ROLE_WORDS : ROLE_DONE)[role] } } : {}),
    body,
    ...(role === 'new' ? {} : { whole: { html: bodyHtml(`${r.row.id}-cf`, r.row.decision, v.links) } }),
  };
}

const quotes = (v: FixView, r: Placed): FixBody => ({
  kind: 'quotes',
  quotes: (v.c.passages ?? []).filter((p) => p.record === r.row.id).map((p) => ({ html: keyedHtml(p.quote, v.links) })),
});

/** Every record as a card, the one that changes first. */
export function fixCards(v: FixView): readonly FixCard[] {
  const pick = v.c.pick;
  if (pick?.way === 'amend') {
    const amend = byId(v, pick.amend);
    const rest = v.records.filter((r) => r !== amend);
    return [...(amend ? [card(v, amend, 'changes', redline(v, amend, viewSwaps(v)))] : []), ...rest.map((r) => card(v, r, r.row.id === pick.keep ? 'stands' : undefined, quotes(v, r)))];
  }
  if (pick?.way === 'blend') {
    const merged = v.by ? [card(v, v.by, 'new', { kind: 'new', prose: { html: bodyHtml(`${v.by.row.id}-cf-new`, v.by.row.decision, v.links) } })] : [];
    return [...merged, ...v.records.map((r) => card(v, r, 'replaced', quotes(v, r)))];
  }
  return v.records.map((r) => card(v, r, undefined, quotes(v, r)));
}
