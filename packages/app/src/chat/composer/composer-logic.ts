// upstream: t3code apps/web/src/composer-logic.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * Where the caret is in the prompt, and what the word under it asks for.
 * The editor counts a chip as one place; the prompt counts its whole
 * source. A `/` word opens the command menu and an `@` word the mention
 * menu. Sprout has no files, skills, pull requests, or citations, so
 * T3's path, `$skill`, `#123`, and citation triggers are not read here.
 */
import { splitPromptIntoComposerSegments, type ComposerPromptSegment } from './mentions.ts';

export type ComposerTriggerKind = 'mention' | 'slash-command';
export type ComposerSlashCommand = 'model' | 'side' | 'btw' | 'clear';

export interface ComposerTrigger {
  readonly kind: ComposerTriggerKind;
  readonly query: string;
  readonly rangeStart: number;
  readonly rangeEnd: number;
}

function clampCursor(text: string, cursor: number): number {
  if (!Number.isFinite(cursor)) return text.length;
  return Math.max(0, Math.min(text.length, Math.floor(cursor)));
}

const isWhitespace = (char: string): boolean => /\s/.test(char);

function tokenStartForCursor(text: string, cursor: number): number {
  let index = cursor - 1;
  while (index >= 0 && !isWhitespace(text[index] ?? '')) index -= 1;
  return index + 1;
}

/** A second slash makes the whole word a path, even when the caret precedes it. */
function isPathWord(text: string, wordStart: number, cursor: number): boolean {
  let wordEnd = cursor;
  while (wordEnd < text.length && !isWhitespace(text[wordEnd] ?? '')) wordEnd += 1;
  return /[/\\]/.test(text.slice(wordStart + 1, wordEnd));
}

/** The prompt offset of a caret the editor counts with each chip as one place. */
export function expandCollapsedComposerCursor(text: string, cursorInput: number, literalText = false): number {
  const collapsed = clampCursor(text, cursorInput);
  if (literalText) return collapsed;
  let remaining = collapsed;
  let expanded = 0;
  for (const segment of splitPromptIntoComposerSegments(text)) {
    if (segment.type === 'mention') {
      if (remaining <= 1) return expanded + (remaining === 0 ? 0 : segment.source.length);
      remaining -= 1;
      expanded += segment.source.length;
      continue;
    }
    if (remaining <= segment.text.length) return expanded + remaining;
    remaining -= segment.text.length;
    expanded += segment.text.length;
  }
  return expanded;
}

const collapsedLength = (segment: ComposerPromptSegment): number => (segment.type === 'text' ? segment.text.length : 1);

/** A caret kept inside the prompt as the editor counts it. */
export function clampCollapsedComposerCursor(text: string, cursorInput: number, literalText = false): number {
  if (literalText) return clampCursor(text, cursorInput);
  const length = splitPromptIntoComposerSegments(text).reduce((total, segment) => total + collapsedLength(segment), 0);
  if (!Number.isFinite(cursorInput)) return length;
  return Math.max(0, Math.min(length, Math.floor(cursorInput)));
}

/** The editor's place for a prompt offset: anywhere inside a chip's source is just past the chip. */
export function collapseExpandedComposerCursor(text: string, cursorInput: number, literalText = false): number {
  const expanded = clampCursor(text, cursorInput);
  if (literalText) return expanded;
  let remaining = expanded;
  let collapsed = 0;
  for (const segment of splitPromptIntoComposerSegments(text)) {
    if (segment.type === 'mention') {
      if (remaining === 0) return collapsed;
      if (remaining <= segment.source.length) return collapsed + 1;
      remaining -= segment.source.length;
      collapsed += 1;
      continue;
    }
    if (remaining <= segment.text.length) return collapsed + remaining;
    remaining -= segment.text.length;
    collapsed += segment.text.length;
  }
  return collapsed;
}

/** The menu the word before the caret opens, if any. */
export function detectComposerTrigger(text: string, cursorInput: number): ComposerTrigger | null {
  const cursor = clampCursor(text, cursorInput);
  const tokenStart = tokenStartForCursor(text, cursor);
  const token = text.slice(tokenStart, cursor);
  if (token.startsWith('/')) {
    if (isPathWord(text, tokenStart, cursor)) return null;
    return { kind: 'slash-command', query: token.slice(1), rangeStart: tokenStart, rangeEnd: cursor };
  }
  if (!token.startsWith('@')) return null;
  return { kind: 'mention', query: token.slice(1), rangeStart: tokenStart, rangeEnd: cursor };
}

/** How much of a paste stays plain so it reaches an open mention search unchanged. */
export function pastedMentionQueryLength(lineBefore: string, pasted: string, mentionQueryActive = true): number {
  if (!mentionQueryActive) return 0;
  if (detectComposerTrigger(lineBefore, lineBefore.length)?.kind !== 'mention') return 0;
  return /^\S*/.exec(pasted)![0].length;
}

export function composerStateAtPromptEnd(text: string, literalText = false): { cursor: number; trigger: ComposerTrigger | null } {
  const cursor = collapseExpandedComposerCursor(text, text.length, literalText);
  return { cursor, trigger: literalText ? null : detectComposerTrigger(text, expandCollapsedComposerCursor(text, cursor)) };
}

/**
 * A replacement ending in a space swallows one space already after the range, so inserting
 * `@SW-12 ` before existing text does not leave a double space.
 */
export function extendReplacementRangeForTrailingSpace(text: string, rangeEnd: number, replacement: string): number {
  if (!replacement.endsWith(' ')) return rangeEnd;
  return text[rangeEnd] === ' ' ? rangeEnd + 1 : rangeEnd;
}

export function replaceTextRange(text: string, rangeStart: number, rangeEnd: number, replacement: string): { text: string; cursor: number } {
  const start = Math.max(0, Math.min(text.length, rangeStart));
  const end = Math.max(start, Math.min(text.length, rangeEnd));
  return { text: `${text.slice(0, start)}${replacement}${text.slice(end)}`, cursor: start + replacement.length };
}
