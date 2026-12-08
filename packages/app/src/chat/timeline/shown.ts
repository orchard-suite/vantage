// upstream: t3code packages/shared/src/toolOutput.ts@81067ae2c3be73c6986eb40c315527df1d700d67
/**
 * What Sprout showed the person mid-turn, read from the call that showed
 * it: words it sent, or a page it drew. Each is a row of its own, never a
 * step. A call that failed showed nothing, so it stays a step, and its
 * error shows there. T3 reads a page from where its server stored it; the
 * hub serves a page of Sprout's from the call's own input.
 */
import { SHOW_TOOLS } from '../../../../hub/src/sprout/contract.ts';
import type { Entry, EntryOf } from '../state/conversation.ts';

export type ShownRow =
  /** Words Sprout sent while it worked. */
  | { readonly kind: 'sent-message'; readonly id: string; readonly at: string; readonly text: string }
  /** A page Sprout drew, in its frame; the hub serves the page from the call, by its id. */
  | { readonly kind: 'html-render'; readonly id: string; readonly at: string; readonly title: string };

const field = (input: unknown, name: string): string | undefined => {
  if (typeof input !== 'object' || input === null) return undefined;
  const value = (input as Record<string, unknown>)[name];
  return typeof value === 'string' && value.trim() !== '' ? value : undefined;
};

/** The row a call shows, or null for a call that shows nothing. */
export function shownRowOf(entry: Entry | undefined): ShownRow | null {
  if (entry?.kind !== 'tool' || entry.ended?.error) return null;
  if (entry.name === SHOW_TOOLS.message) {
    const text = field(entry.input, 'message');
    return text === undefined ? null : { kind: 'sent-message', id: entry.id, at: entry.at, text };
  }
  if (entry.name === SHOW_TOOLS.page) {
    return field(entry.input, 'html') === undefined ? null : { kind: 'html-render', id: entry.id, at: entry.at, title: field(entry.input, 'title')?.trim() ?? 'Page' };
  }
  return null;
}

/** Whether a call shows the person something, so it is drawn as that and not as a step. */
export const isShowCall = (entry: Entry | undefined): entry is EntryOf<'tool'> => shownRowOf(entry) !== null;
