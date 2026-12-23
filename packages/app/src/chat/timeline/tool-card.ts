/**
 * A slow tool's call on its live card (ORC-0085): how the card reads from
 * the call, what the runtime's gate told of it, and how its turn ended.
 * One card serves every tool whose shelf entry names one; none is drawn
 * for one tool alone. The drawing is tool-card-row.tsx.
 */
import type { ToolCell, TurnOutcome } from '../../../../hub/src/sprout/contract.ts';
import type { Entry, EntryOf, ToolLive } from '../state/conversation.ts';

export type ToolCardState = 'running' | 'stopping' | 'stopped' | 'done' | 'failed';

export const TOOL_CARD_STATE_WORDS: Readonly<Record<ToolCardState, string>> = { running: 'Running', stopping: 'Stopping', stopped: 'Stopped', done: 'Done', failed: 'Failed' };

/** Whether a call shows on a live card: the gate told how its card reads. */
export const isCardCall = (entry: Entry | undefined): entry is EntryOf<'tool'> & { readonly live: ToolLive & { readonly card: NonNullable<ToolLive['card']> } } => entry?.kind === 'tool' && entry.live?.card !== undefined;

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

/** The rows the call read so far, as its newest step that counts them says. */
export const rowsSoFar = (live: ToolLive): number | undefined => live.steps.findLast((s) => s.rows !== undefined)?.rows;

/** Every column a step said it masked, each once, in the order they came. */
export const maskedColumns = (live: ToolLive): readonly string[] => [...new Set(live.steps.flatMap((s) => s.masked ?? []))];

/** The newest preview of the first rows a step carried. */
export const latestPreview = (live: ToolLive): { readonly columns: readonly string[]; readonly rows: readonly (readonly ToolCell[])[] } | undefined => live.steps.findLast((s) => s.preview !== undefined)?.preview;

const count = (n: number, one: string, many: string): string => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`;

/**
 * The card in one line, once the call ended: the rows it read and the
 * columns it masked, else its newest step, and how long it took.
 */
export function toolCardSummary(entry: EntryOf<'tool'>, live: ToolLive, state: ToolCardState, ms: number): string {
  const rows = rowsSoFar(live);
  const masked = maskedColumns(live).length;
  const facts: string[] = [];
  if (state === 'done' && rows !== undefined) facts.push(count(rows, 'row', 'rows'));
  else if (state === 'failed') facts.push(firstLine(entry.ended?.output) ?? live.steps.at(-1)?.message ?? 'The call failed');
  else if (state === 'stopped') facts.push(`stopped after ${clock(ms)}`);
  else {
    const last = live.steps.at(-1)?.message;
    if (last) facts.push(last);
  }
  if (masked > 0 && state === 'done') facts.push(count(masked, 'masked column', 'masked columns'));
  if (state !== 'stopped') facts.push(clock(ms));
  return facts.join(' · ');
}

function firstLine(text: string | undefined): string | undefined {
  const line = text?.split('\n').find((l) => l.trim() !== '' && !/^\d{3}\s/.test(l.trim()))?.trim();
  return line ? (line.length > 160 ? `${line.slice(0, 159)}…` : line) : undefined;
}
