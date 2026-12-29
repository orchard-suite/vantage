/**
 * A slow tool's calls on their live card (ORC-0085): one card for a run of
 * one tool's calls in a turn, how each call reads at a moment from what the
 * runtime's gate told of it, and the words the card says of them. One card
 * serves every tool whose shelf entry names one; none is drawn for one
 * tool alone. The drawing is tool-card-row.tsx and the files beside it.
 */
import { SPROUT_NAME, type ToolCard, type ToolCell, type ToolResult, type TurnOutcome } from '../../../../hub/src/sprout/contract.ts';
import type { Entry, EntryOf, ToolLive } from '../state/conversation.ts';

export type ToolCardState = 'running' | 'stopping' | 'stopped' | 'done' | 'failed';

export const TOOL_CARD_STATE_WORDS: Readonly<Record<ToolCardState, string>> = { running: 'Running', stopping: 'Stopping', stopped: 'Stopped', done: 'Done', failed: 'Failed' };

/** A call that shows on a live card: the gate told how its card reads. */
export type CardEntry = EntryOf<'tool'> & { readonly live: ToolLive & { readonly card: ToolCard } };

/** Whether a call shows on a live card. */
export const isCardCall = (entry: Entry | undefined): entry is CardEntry => entry?.kind === 'tool' && entry.live?.card !== undefined;

/**
 * Where a call stands. A stop ends a call as a failure, so a call that
 * failed, or never ended, in a turn the person stopped reads Stopped; so
 * does one whose turn ended without it.
 */
export function toolCardState(entry: EntryOf<'tool'>, outcome: TurnOutcome | undefined, stopping: boolean): ToolCardState {
  if (outcome === 'stopped' && (!entry.ended || entry.ended.error)) return 'stopped';
  if (entry.ended) return entry.ended.error ? 'failed' : 'done';
  if (outcome !== undefined) return 'stopped';
  return stopping ? 'stopping' : 'running';
}

/** A span of time as m:ss. */
export function clock(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/** A count with its separators. */
export const num = (n: number): string => n.toLocaleString('en-US');

/** Rows as a dataset: its columns, each row's cells, and whether the product holds more than it answered. */
export interface CallRows {
  readonly columns: readonly string[];
  readonly rows: readonly (readonly ToolCell[])[];
  readonly more: boolean;
  /** Every row the answer held, so they can be kept; a preview's rows are only the first the product showed. */
  readonly whole: boolean;
  /** How many rows the answer held, as its steps counted them, where that is more than these. */
  readonly of?: number;
}

/** One call as its card reads it now. */
export interface CallView {
  readonly entry: CardEntry;
  readonly card: ToolCard;
  readonly state: ToolCardState;
  /** How long it has run, or ran: from when the gate began it, since a call that waited in line has not run while it waited. */
  readonly ms: number;
  readonly steps: CardEntry['live']['steps'];
  readonly masked: readonly string[];
  /** A count against its total, when the product counts its work. */
  readonly progress?: { readonly progress: number; readonly total: number };
  readonly rows?: CallRows;
  /** Why it failed, in one line. */
  readonly error?: string;
}

const live = (s: ToolCardState): boolean => s === 'running' || s === 'stopping';
export const isLive = (v: Pick<CallView, 'state'>): boolean => live(v.state);

/** A call as its card reads it at `now`. */
export function callView(entry: CardEntry, outcome: TurnOutcome | undefined, stopping: boolean, now: number): CallView {
  const { card, steps, result } = entry.live;
  const state = toolCardState(entry, outcome, stopping);
  const began = Date.parse(entry.live.began ?? entry.at);
  const last = steps.at(-1);
  const end = entry.ended ? Date.parse(entry.ended.at) : last ? Date.parse(last.at) : began;
  const counted = steps.findLast((s) => s.total !== undefined && s.progress !== undefined);
  const masked = [...new Set(steps.flatMap((s) => s.masked ?? []))];
  const rows = state === 'done' ? rowsOf(result, entry.live) : undefined;
  const error = state === 'failed' ? (firstLine(entry.ended?.output) ?? steps.findLast((s) => s.tone === 'fail')?.message ?? 'The call failed.') : undefined;
  return {
    entry,
    card,
    state,
    ms: (live(state) ? now : end) - began,
    steps,
    masked,
    ...(counted?.total ? { progress: { progress: counted.progress ?? 0, total: counted.total } } : {}),
    ...(rows ? { rows } : {}),
    ...(error ? { error } : {}),
  };
}

/** A call's rows: every row its answer held, where the gate told them, else the newest preview its steps carried. */
function rowsOf(result: ToolResult | undefined, l: ToolLive): CallRows | undefined {
  if (result && result.columns.length > 0) return { columns: result.columns, rows: result.rows, more: result.more, whole: true };
  const preview = l.steps.findLast((s) => s.preview !== undefined)?.preview;
  if (!preview || preview.columns.length === 0) return undefined;
  const counted = l.steps.findLast((s) => s.rows !== undefined)?.rows;
  return { columns: preview.columns, rows: preview.rows, more: false, whole: false, ...(counted !== undefined && counted > preview.rows.length ? { of: counted } : {}) };
}

/** The first line of an answer that says something, past its status line. */
function firstLine(text: string | undefined): string | undefined {
  const line = text?.split('\n').find((l) => l.trim() !== '' && !/^\d{3}\s/.test(l.trim()))?.trim();
  return line ? (line.length > 160 ? `${line.slice(0, 159)}…` : line) : undefined;
}

/** The product as the card names it. */
export const productOf = (card: ToolCard): string => card.product ?? 'the product';
const productsOwn = (card: ToolCard): string => (card.product ? `${card.product}'s` : "the product's");

/** What the clock races: the product's own limit until it passes, then the agent's; nothing for a call that counts its work. */
export function raceOf(v: CallView): number {
  if (v.progress) return 0;
  return v.card.limit && v.ms < v.card.limit ? v.card.limit : (v.card.cap ?? 0);
}

/** How far round the running call's ring is drawn. */
export const ringOf = (v: CallView): number => (raceOf(v) ? v.ms / raceOf(v) : v.progress ? v.progress.progress / v.progress.total : 0.15);

/** Whether a failed call ran past its product's own limit. */
export const pastLimit = (v: CallView): boolean => v.state === 'failed' && !!v.card.limit && v.ms >= v.card.limit;

/** The one line under a call's question once it ended: its rows and time, why it failed, or that it was stopped. */
export function metaWords(v: CallView): { readonly lead?: string; readonly tone?: 'bad' | 'warn'; readonly time: string } {
  const time = clock(v.ms);
  if (v.state === 'done') {
    const count = v.rows?.whole ? v.rows.rows.length : v.rows?.of ?? v.steps.findLast((s) => s.rows !== undefined)?.rows;
    return count !== undefined ? { lead: `${num(count)} rows`, time } : { time };
  }
  if (v.state === 'failed') return { lead: pastLimit(v) ? `Ran past the ${clock(v.card.limit ?? 0)} limit` : (v.error ?? 'Failed'), tone: 'bad', time };
  return { lead: 'Stopped', tone: 'warn', time };
}

/** What every call that missed shares, said once: each ran past the product's limit, or each failed the same way. */
export function sharedReason(missed: readonly CallView[]): string {
  const failed = missed.filter((v) => v.state === 'failed');
  if (failed.length !== missed.length || failed.length === 0) return '';
  if (failed.every(pastLimit)) return `${failed.length === 1 ? 'It' : 'Each'} ran past ${productsOwn(failed[0]!.card)} ${clock(failed[0]!.card.limit ?? 0)} limit`;
  return failed.every((v) => v.error === failed[0]!.error) ? (failed[0]!.error ?? '') : '';
}

/** How a run's calls ended, as counts in order. */
export function countsOf(calls: readonly CallView[]): readonly { readonly n: number; readonly words: string; readonly tone: 'ok' | 'bad' | 'warn' }[] {
  const n = (s: ToolCardState): number => calls.filter((v) => v.state === s).length;
  return [
    { n: n('done'), words: 'answered', tone: 'ok' as const },
    { n: n('failed'), words: 'failed', tone: 'bad' as const },
    { n: n('stopped'), words: 'stopped', tone: 'warn' as const },
  ].filter((c) => c.n > 0);
}

/** The line under the running call's bar: how long before the product gives up, or before Sprout stops it. */
export function leftWords(v: CallView, agent: string = SPROUT_NAME): { readonly lead?: string; readonly strong?: string; readonly tail?: string; readonly warn?: string } {
  const cap = v.card.cap ? ` ${agent} stops at ${clock(v.card.cap)}.` : '';
  if (v.state === 'stopping') return { tail: 'Stopping. The answer so far will be kept.' };
  if (v.progress) return { strong: `${Math.round((v.progress.progress / v.progress.total) * 100)}%`, tail: ` done, ${clock(v.ms)} in.${cap}` };
  const limit = v.card.limit;
  if (limit && v.ms < limit) return { strong: clock(limit - v.ms), tail: ` before ${productOf(v.card)} gives up.${cap}` };
  if (limit && v.card.cap) return { warn: `Past ${productsOwn(v.card)} ${clock(limit)} limit.`, lead: ` ${agent} stops in `, strong: clock(v.card.cap - v.ms), tail: '.' };
  return v.card.cap ? { tail: `${agent} stops at ${clock(v.card.cap)}.` } : {};
}

/** The fold that opens a call's query and steps, by what it holds. */
export const howWords = (v: CallView): string => `${v.card.shows ? 'Query and ' : ''}${v.steps.length} ${v.steps.length === 1 ? 'step' : 'steps'}`;
