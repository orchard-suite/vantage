/**
 * A conflict's suggested fix, drawn the one way the conflict page and the
 * Desk's stage both show it (VAN-3072, VAN-5017): a headline that says the
 * fix, and each record as a card. An amendment shows struck and inserted in
 * the changed record's own words, in the block of its text that holds them;
 * the record that stands, and every side of a merge or a clash with no fix,
 * shows the passages that clash.
 */
import type { KeyLinks } from '@vantage/model';
import type { ConflictPick, ConflictRow } from '../standards/repo.ts';
import type { PlacedRow } from '../decisions/repo.ts';
import { refOf } from '../decisions/repo.ts';
import { recordUrl } from '../decisions/read.ts';
import { fieldHolding } from '../conflicts/records.ts';
import { STATUS_LABEL } from '../decisions/types.ts';
import { escapeHtml } from './html.ts';
import { keyChip } from './grammar.ts';
import { seal } from './marks.ts';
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
}

/** How sure the agent is, as words (conflicts/records.ts CONFIDENCE). */
export const SURE_WORDS: Record<ConflictPick['confidence'], string> = { sure: 'Very sure', leaning: 'Fairly sure', split: 'Unsure' };
const SURE_STEPS: Record<ConflictPick['confidence'], number> = { split: 1, leaning: 2, sure: 3 };

/** How sure, as three steps and its words. */
export function sureMeter(confidence: ConflictPick['confidence']): string {
  const on = SURE_STEPS[confidence];
  return `<span class="cf-sure"><span class="cf-steps" aria-hidden="true">${[1, 2, 3].map((n) => `<i${n <= on ? ' class="on"' : ''}></i>`).join('')}</span>${escapeHtml(SURE_WORDS[confidence])}</span>`;
}

const chip = (r: Placed): string => keyChip(refOf(r.row), recordUrl(r.workspace, refOf(r.row)));
const byId = (v: FixView, id: string | undefined): Placed | undefined => v.records.find((r) => r.row.id === id);

/** The headline: what the fix does, to which records. */
export function fixHeadline(v: FixView): string {
  const pick = v.c.pick;
  const all = v.records.map(chip);
  const both = all.length > 2 ? `${all.slice(0, -1).join(', ')}, and ${all.at(-1)}` : all.join(' and ');
  if (pick?.way === 'amend') {
    const amend = byId(v, pick.amend);
    const keep = byId(v, pick.keep);
    if (amend && keep) return `Change ${chip(amend)} so it agrees with ${chip(keep)}`;
  }
  if (pick?.way === 'blend') return `Merge ${both} into ${v.by ? chip(v.by) : 'one new record'}`;
  if (pick?.way === 'none') return `${both} may not clash at all`;
  return `${both} clash`;
}

type Role = 'changes' | 'stands' | 'replaced' | 'new' | undefined;
const ROLE_WORDS: Record<Exclude<Role, undefined>, string> = { changes: 'changes', stands: 'stands', replaced: 'is replaced', new: 'new record' };
const ROLE_DONE: Record<Exclude<Role, undefined>, string> = { changes: 'changed', stands: 'stood', replaced: 'replaced', new: 'new record' };

const FIELD_WORDS = { decision: 'decision', context: 'context', consequences: 'consequences' } as const;
/** A word no record holds, swapped in before the markdown renders and swapped for the redline after. */
const SWAP = 'VTCONFLICTSWAP';

/**
 * The block of the changed record's text that holds the old words, with them
 * struck and the new words inserted (once settled, the block that holds the
 * new ones); or, when its text moved since the pick, the two passages alone
 * with a line that says so.
 */
function redline(v: FixView, r: Placed, pick: ConflictPick): string {
  const old = pick.old ?? '';
  const next = pick.new ?? '';
  const swap = `<del>${keyedHtml(old, v.links)}</del> <ins>${keyedHtml(next, v.links)}</ins>`;
  // Open, the record still says the old words; settled, it says the new ones.
  const was = old ? fieldHolding(r.row, old) : undefined;
  const said = was ? old : next;
  const field = was ?? (next ? fieldHolding(r.row, next) : undefined);
  if (!field) return `<p class="cf-moved">${escapeHtml(`${refOf(r.row)} changed since the fix was suggested, so its words before and after stand alone here.`)}</p><p class="cf-redline">${swap}</p>`;
  const block = r.row[field].split(/\n{2,}/).find((b) => b.includes(said)) ?? said;
  const html = bodyHtml(`cf-${v.c.number}-fix`, block.replace(said, SWAP), v.links).replace(SWAP, swap);
  return `<p class="cf-in">In its ${FIELD_WORDS[field]}</p><div class="cf-redline">${html}</div>`;
}

function card(v: FixView, r: Placed, role: Role, inner: string): string {
  const day = r.row.decided_on ? `${STATUS_LABEL[r.row.status]} ${r.row.decided_on}` : STATUS_LABEL[r.row.status];
  const tag = role ? `<span class="cf-tag cf-${role}">${escapeHtml((v.c.state === 'open' ? ROLE_WORDS : ROLE_DONE)[role])}</span>` : '';
  const whole = role === 'new' ? '' : `<details class="cf-whole"><summary>Read all of ${escapeHtml(refOf(r.row))}</summary>${bodyHtml(`${r.row.id}-cf`, r.row.decision, v.links)}</details>`;
  return `<section class="cf-rec${role ? ` cf-is-${role}` : ''}" aria-label="${escapeHtml(refOf(r.row))}"><header>${seal(r.row.status)}${chip(r)}${tag}<span class="cf-day">${escapeHtml(day)}</span></header><h3>${escapeHtml(r.row.title)}</h3>${inner}${whole}</section>`;
}

const quotes = (v: FixView, r: Placed): string =>
  (v.c.passages ?? [])
    .filter((p) => p.record === r.row.id)
    .map((p) => `<blockquote class="cf-quote">${keyedHtml(p.quote, v.links)}</blockquote>`)
    .join('');

/** Every record as a card, the one that changes first. */
export function fixCards(v: FixView): string {
  const pick = v.c.pick;
  if (pick?.way === 'amend') {
    const amend = byId(v, pick.amend);
    const rest = v.records.filter((r) => r !== amend);
    return `<div class="cf-cards">${amend ? card(v, amend, 'changes', redline(v, amend, pick)) : ''}${rest.map((r) => card(v, r, r.row.id === pick.keep ? 'stands' : undefined, quotes(v, r))).join('')}</div>`;
  }
  if (pick?.way === 'blend') {
    const merged = v.by ? card(v, v.by, 'new', `<div class="cf-redline">${bodyHtml(`${v.by.row.id}-cf-new`, v.by.row.decision, v.links)}</div>`) : '';
    return `<div class="cf-cards">${merged}${v.records.map((r) => card(v, r, 'replaced', quotes(v, r))).join('')}</div>`;
  }
  return `<div class="cf-cards">${v.records.map((r) => card(v, r, undefined, quotes(v, r))).join('')}</div>`;
}
