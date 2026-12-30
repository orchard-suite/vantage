// upstream: t3code apps/web/src/composer-editor-mentions.ts@81067ae2c3be73c6986eb40c315527df1d700d67
/**
 * The message box's text, split into plain text, mentions, and quotes. A
 * mention names a hub thing by its address (an item key, a record's
 * citation, a workspace and document), written `@ADDRESS`, or `@"an
 * address"` when it holds a space, and becomes a chip once whitespace
 * follows it, as T3's `@path` does. A quote is a `[Sprout quote](...)` link
 * to a passage of one of Sprout's answers, and is a chip at once, as is a
 * link to one of the person's conversations. Sprout has
 * no files, skills, context references, or second models, so T3's file
 * links, `$skill`, and model tokens are not read here.
 */
import { collectQuotes, type Quote } from '../../../../hub/src/sprout/quotes.ts';
import { chatLinksHere } from '../lib/chat-link.ts';

export type ComposerPromptSegment =
  | { readonly type: 'text'; text: string }
  | { readonly type: 'mention'; readonly address: string; readonly source: string }
  | { readonly type: 'citation'; readonly quote: Quote; readonly source: string }
  | { readonly type: 'chat'; readonly id: string; readonly title: string; readonly source: string };

export interface MentionToken {
  readonly type: 'mention';
  readonly value: string;
  readonly source: string;
  readonly start: number;
  readonly end: number;
}

export interface QuoteToken {
  readonly type: 'citation';
  readonly quote: Quote;
  readonly source: string;
  readonly start: number;
  readonly end: number;
}

export interface ChatToken {
  readonly type: 'chat';
  readonly id: string;
  /** The title the link was written with; empty for a bare address. */
  readonly title: string;
  readonly source: string;
  readonly start: number;
  readonly end: number;
}

export type InlineToken = MentionToken | QuoteToken | ChatToken;

const MENTION_TOKEN_REGEX = /(^|\s)@(?:"((?:\\.|[^"\\])*)"|([^\s@"]+))(?=\s)/g;

function stripTrailingMentionPunctuation(path: string): string {
  let end = path.length;
  let extraCloseParens = 0;
  for (const char of path) {
    if (char === ')') extraCloseParens += 1;
    else if (char === '(') extraCloseParens -= 1;
  }
  while (end > 0) {
    const char = path[end - 1] ?? '';
    if (char === ')' && extraCloseParens > 0) extraCloseParens -= 1;
    else if (!/[.,!?;:]/.test(char)) break;
    end -= 1;
  }
  return path.slice(0, end);
}

/** The mentions in the text, each once whitespace confirms it, and its quotes and linked conversations, in order. */
export function collectComposerPromptInlineTokens(text: string): InlineToken[] {
  const mentions = collectMentions(text);
  const links: InlineToken[] = [
    ...collectQuotes(text).map((match) => ({ type: 'citation' as const, quote: match.quote, source: match.source, start: match.start, end: match.end })),
    ...chatLinksHere(text).map((link) => ({ type: 'chat' as const, id: link.id, title: link.title ?? '', source: link.source, start: link.start, end: link.end })),
  ];
  if (links.length === 0) return mentions;
  // An unfinished @ mention can otherwise consume the start of a link label.
  return [...mentions.filter((token) => !links.some((link) => token.start < link.end && token.end > link.start)), ...links].sort((left, right) => left.start - right.start);
}

function collectMentions(text: string): MentionToken[] {
  const matches: MentionToken[] = [];
  for (const match of text.matchAll(MENTION_TOKEN_REGEX)) {
    const fullMatch = match[0];
    const prefix = match[1] ?? '';
    const quoted = match[2];
    const raw = match[3] ?? '';
    const value = quoted !== undefined ? quoted.replace(/\\(["\\])/g, '$1') : stripTrailingMentionPunctuation(raw);
    if (!value) continue;
    const start = (match.index ?? 0) + prefix.length;
    const trimmed = quoted === undefined ? raw.length - value.length : 0;
    const end = start + fullMatch.length - prefix.length - trimmed;
    matches.push({ type: 'mention', value, source: text.slice(start, end), start, end });
  }
  return matches;
}

function rangeIncludesIndex(start: number, end: number, index: number): boolean {
  return start <= index && index < end;
}

function pushTextSegment(segments: ComposerPromptSegment[], text: string): void {
  if (!text) return;
  const last = segments[segments.length - 1];
  if (last && last.type === 'text') {
    last.text += text;
    return;
  }
  segments.push({ type: 'text', text });
}

/** Whether a selection takes the space that keeps a mention a chip. */
export function selectionTouchesMentionBoundary(prompt: string, start: number, end: number): boolean {
  if (!prompt || start >= end) return false;
  return collectMentions(prompt).some((match) => {
    const before = match.start - 1;
    const after = match.end;
    if (before >= 0 && /\s/.test(prompt[before] ?? '') && rangeIncludesIndex(start, end, before)) return true;
    return after < prompt.length && /\s/.test(prompt[after] ?? '') && rangeIncludesIndex(start, end, after);
  });
}

export function splitPromptIntoComposerSegments(prompt: string): ComposerPromptSegment[] {
  const segments: ComposerPromptSegment[] = [];
  if (!prompt) return segments;
  let cursor = 0;
  for (const match of collectComposerPromptInlineTokens(prompt)) {
    if (match.start < cursor) continue;
    if (match.start > cursor) pushTextSegment(segments, prompt.slice(cursor, match.start));
    if (match.type === 'citation') segments.push({ type: 'citation', quote: match.quote, source: match.source });
    else if (match.type === 'chat') segments.push({ type: 'chat', id: match.id, title: match.title, source: match.source });
    else segments.push({ type: 'mention', address: match.value, source: match.source });
    cursor = match.end;
  }
  if (cursor < prompt.length) pushTextSegment(segments, prompt.slice(cursor));
  return segments;
}

// A mention ends before whitespace, so only its own trailing punctuation may follow it at the end.
const TRAILING_TOKEN_DELIMITER = /^[.,!?;:)]*$/;

/** A prompt trimmed of its end gets back the one space that keeps a last mention a chip. */
export function restoreTrailingTokenSpace(text: string): string {
  const endsInToken = (value: string) => collectMentions(value).some((token) => TRAILING_TOKEN_DELIMITER.test(text.slice(token.end)));
  return !endsInToken(text) && endsInToken(`${text} `) ? `${text} ` : text;
}
