// upstream: t3code timeline.minimap@6bf0941c9a070d2fedd63d683c51b645a20ec65d
/**
 * The minimap's rules: one strip for each message the person sent, and one
 * for each question that still waits on them where it was asked, where
 * each strip sits on the rail, which strips share a mark when the rail is
 * short, which turn the reader is on, and the words its preview shows.
 */
import { plainWords } from '../../../../hub/src/sprout/chat-links.ts';
import { personWords } from '../../../../hub/src/page-comments/contract.ts';
import { markdownPlainText } from '../announce/markdown-plain-text.ts';
import type { TimelineRow } from './rows.ts';

export interface TimelineMinimapItem {
  readonly id: string;
  readonly rowIndex: number;
  readonly userText: string | null;
  readonly assistantText: string | null;
  /** A question that still waits on the person, not a message of theirs: it starts no turn. */
  readonly waits?: true;
}

const TIMELINE_MINIMAP_ITEM_SPACING = 8;
export const TIMELINE_MINIMAP_MIN_ITEMS = 2;
export const TIMELINE_MINIMAP_TARGET_OFFSET = 24;
// Relative to the timeline, not the window, so endpoint previews (centered on their strip) still fit above and below the rail.
const TIMELINE_MINIMAP_MAX_HEIGHT_CSS = 'max(4rem, calc(100% - 14.75rem))';
const TIMELINE_MINIMAP_PERSISTENT_GUTTER = 48;
// Strips are 2px tall; centers 4px apart or closer merge into one bar once layout rounds their positions.
const TIMELINE_MINIMAP_MIN_MARK_SPACING = 5;
const TIMELINE_MINIMAP_HIT_STRIP_LEFT = 32;
const TIMELINE_MINIMAP_HIT_STRIP_MAX_WIDTH = 40;
const TIMELINE_MINIMAP_NAVIGATION_REACH = 14;
// The preview shows a few lines; bound the parsing work for long messages and answers that stream.
const PREVIEW_SOURCE_CHARS = 1_500;

/** One item for each message the person sent, with the last answer its turn gave, and one for each question that waits. */
export function deriveTimelineMinimapItems(rows: readonly TimelineRow[]): TimelineMinimapItem[] {
  const items: TimelineMinimapItem[] = [];
  rows.forEach((row, index) => {
    if (row.kind === 'update' && row.waits !== undefined) items.push({ id: row.id, rowIndex: index, userText: `Asked you: ${row.waits}`, assistantText: 'Still waits on your answer.', waits: true });
    if (row.kind !== 'message' || row.role !== 'user') return;
    items.push({ id: row.id, rowIndex: index, userText: personWords(row.text), assistantText: finalAssistantText(rows, index) });
  });
  return items;
}

function finalAssistantText(rows: readonly TimelineRow[], userRowIndex: number): string | null {
  let text: string | null = null;
  for (let index = userRowIndex + 1; index < rows.length; index += 1) {
    const row = rows[index];
    // What follows answers another chat, not the person.
    if (row?.kind === 'chat-message' && row.starts) break;
    if (row?.kind !== 'message' || row.under) continue;
    if (row.role === 'user') break;
    // A later answer with no words, as when a turn wakes and says nothing, keeps the reply before it.
    if (/\S/.test(row.text)) text = row.text;
  }
  return text;
}

/** Whether cutting at `index` splits a character written as two UTF-16 units. */
export function splitsSurrogatePair(text: string, index: number): boolean {
  if (index <= 0 || index >= text.length) return false;
  const before = text.charCodeAt(index - 1);
  const after = text.charCodeAt(index);
  return before >= 0xd800 && before <= 0xdbff && after >= 0xdc00 && after <= 0xdfff;
}

function minimapPreview(markdown: string | null): string | null {
  if (markdown === null) return null;
  const compact = markdownPlainText(markdown.slice(0, splitsSurrogatePair(markdown, PREVIEW_SOURCE_CHARS) ? PREVIEW_SOURCE_CHARS - 1 : PREVIEW_SOURCE_CHARS));
  return compact.length > 0 ? compact : null;
}

/** The item as its preview shows it: each side as one line of plain words. */
export function resolveTimelineMinimapPreview(item: TimelineMinimapItem | null): TimelineMinimapItem | null {
  return item === null ? null : { ...item, userText: minimapPreview(item.userText === null ? null : plainWords(item.userText)), assistantText: minimapPreview(item.assistantText) };
}

export function resolveTimelineMinimapHeightStyle(itemCount: number): string {
  const naturalHeight = Math.max(1, (itemCount - 1) * TIMELINE_MINIMAP_ITEM_SPACING);
  return `min(${naturalHeight}px, ${TIMELINE_MINIMAP_MAX_HEIGHT_CSS})`;
}

export function resolveTimelineMinimapTopPercent(index: number, itemCount: number): number {
  if (itemCount <= 1) return 0;
  return (Math.max(0, Math.min(index, itemCount - 1)) / (itemCount - 1)) * 100;
}

/** Strips that fit the measured rail; past that, neighbouring items share one. */
export function resolveTimelineMinimapMarkCount(itemCount: number, railHeight: number): number {
  if (railHeight <= 0) return itemCount;
  const capacity = Math.floor(railHeight / TIMELINE_MINIMAP_MIN_MARK_SPACING) + 1;
  return Math.min(itemCount, Math.max(2, capacity));
}

/** The strip nearest the item's own position on the rail. */
export function resolveTimelineMinimapMarkIndex(itemIndex: number, itemCount: number, markCount: number): number {
  if (markCount >= itemCount) return itemIndex;
  return Math.round((itemIndex / (itemCount - 1)) * (markCount - 1));
}

export function resolveTimelineMinimapIndexFromPointer(input: { readonly itemCount: number; readonly railTop: number; readonly railHeight: number; readonly pointerY: number }): number | null {
  if (input.itemCount <= 0 || input.railHeight <= 0) return null;
  if (input.itemCount === 1) return 0;
  const progress = Math.max(0, Math.min(1, (input.pointerY - input.railTop) / input.railHeight));
  return Math.max(0, Math.min(input.itemCount - 1, Math.round(progress * (input.itemCount - 1))));
}

/** A turn spans its user message up to the next one, so a long reply keeps its strip lit. */
export function isTimelineMinimapTurnVisible(turnStartRowIndex: number, nextTurnStartRowIndex: number | undefined, visibleStart: number | null | undefined, visibleEnd: number | null | undefined): boolean {
  return visibleStart != null && visibleEnd != null && turnStartRowIndex <= visibleEnd && (nextTurnStartRowIndex === undefined || nextTurnStartRowIndex > visibleStart);
}

export function resolveTimelineMinimapCurrentIndex(input: { readonly visibleStart: number | null | undefined; readonly visibleEnd: number | null | undefined; readonly rowIndices: readonly number[] }): number | null {
  if (input.visibleStart == null || input.visibleEnd == null) return null;
  let precedingIndex: number | null = null;
  for (const [index, rowIndex] of input.rowIndices.entries()) {
    // Prefer the first visible user message, otherwise the turn being read.
    if (rowIndex >= input.visibleStart) return rowIndex <= input.visibleEnd ? index : precedingIndex;
    precedingIndex = index;
  }
  return precedingIndex;
}

export function resolveTimelineMinimapHasPersistentGutter(sideGutter: number): boolean {
  return sideGutter >= TIMELINE_MINIMAP_PERSISTENT_GUTTER;
}

export function resolveTimelineMinimapHitStrip(measuredSideGutter: number): { readonly left: number; readonly width: number } {
  const sideGutter = Number.isFinite(measuredSideGutter) ? Math.max(0, Math.floor(measuredSideGutter)) : 0;
  // A narrow gutter keeps a hover target at its edge.
  if (sideGutter < TIMELINE_MINIMAP_HIT_STRIP_LEFT + TIMELINE_MINIMAP_NAVIGATION_REACH) return { left: 0, width: Math.min(8, sideGutter) };
  return { left: TIMELINE_MINIMAP_HIT_STRIP_LEFT, width: Math.min(TIMELINE_MINIMAP_HIT_STRIP_MAX_WIDTH, sideGutter - TIMELINE_MINIMAP_HIT_STRIP_LEFT) };
}

export function resolveTimelineMinimapNavigationInteractive(collapsedWidth: number): boolean {
  return collapsedWidth >= TIMELINE_MINIMAP_NAVIGATION_REACH;
}

/** The first and last row, by their place in the list, that show between `viewTop` and `viewBottom`. */
export function visibleRowRange(rows: readonly { readonly top: number; readonly bottom: number }[], viewTop: number, viewBottom: number): { readonly start: number | null; readonly end: number | null } {
  let start: number | null = null;
  let end: number | null = null;
  rows.forEach((row, index) => {
    if (row.top < viewBottom && Math.max(row.bottom, row.top + 1) > viewTop) {
      start ??= index;
      end = index;
    }
  });
  return { start, end };
}
