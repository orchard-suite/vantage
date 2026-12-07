// upstream: t3code timeline.folds@7c6d78336c9655ac43953bbe0d82c0fa165269a2
/**
 * Which of a finished turn's replies stay in view when the turn folds,
 * besides its last one: the reply a question followed, and the answer a
 * short sign-off came after. Everything else Sprout said along the way
 * folds with its work.
 */

/** One finished turn in order, reduced to what decides which replies a fold keeps visible. */
export type TurnFoldReplyEntry =
  | { readonly kind: 'assistant'; readonly id: string; readonly text: string }
  | { readonly kind: 'question-answer' }
  | { readonly kind: 'interactive-pause' }
  | { readonly kind: 'reasoning' }
  | { readonly kind: 'work'; readonly toolName?: string | undefined };

type AssistantReply = Extract<TurnFoldReplyEntry, { readonly kind: 'assistant' }>;

const RICH_STRUCTURE_RE = /(?:^#{1,6}\s+\S|^```|^\|.+\|\s*$)/m;
const LIST_ITEM_RE = /^\s*(?:[-*+]|\d+\.)\s+\S/gm;
// Tools an agent calls to wait or tidy up after it has already answered.
const HOUSEKEEPING_TOOL_RE =
  /(?:^|[._:/-])(?:watch_pull_request|unwatch_pull_request|link_pull_requests?|link_issue|t3_background_wait|taskstop|manage_task|t3_preview_close|preview_close|device_close|t3_thread_organize)$/i;
const MAX_HOUSEKEEPING_TOOLS = 4;
const MIN_ANSWER_LENGTH = 180;

const toolMatches = (entry: TurnFoldReplyEntry, pattern: RegExp): boolean => entry.kind === 'work' && entry.toolName !== undefined && pattern.test(entry.toolName);

const INTERIM_NARRATION_START_RE =
  /^(?:now )?(?:let me|i(?:['’]ll| will| am|['’]m) (?:now |going to )?(?:check|read|look|inspect|run|search|edit|update|fix|test|verify|start|open|create|write|build|investigate|fetch|pull|push|commit|wait|watch|review|compare|trace|find|grep|scan|query|continue|proceed|try|clean|kill|stop)|i(?:['’]m| am) (?:now |still |currently )?(?:checking|reading|looking|inspecting|running|searching|editing|updating|fixing|testing|verifying|starting|opening|creating|writing|building|investigating|fetching|pulling|pushing|committing|waiting|watching|reviewing|comparing|tracing|finding|grepping|scanning|querying|continuing|proceeding|trying|cleaning|killing|stopping))\b/i;
// "Let me" also opens answers and sign-offs, such as "Let me be clear: ..." or "Let me know ...".
const ANSWER_OPENER_RE = /^(?:now )?let me\s+(?:just |briefly )?(?:take a (?:moment|second) to )?(?:know|be (?:clear|honest|direct|upfront|explicit)|summarize|explain|clarify|recap|answer|restate|reiterate)\b/i;

/** First-person progress notes such as "Let me check" or "I'm running". English only. */
export function looksLikeInterimNarration(text: string): boolean {
  const trimmed = text.trim();
  return INTERIM_NARRATION_START_RE.test(trimmed) && !ANSWER_OPENER_RE.test(trimmed);
}

function isShortInterimNarration(text: string): boolean {
  return text.length < 320 && !text.includes('\n\n') && !RICH_STRUCTURE_RE.test(text) && !text.match(LIST_ITEM_RE) && looksLikeInterimNarration(text);
}

/** A short sign-off with no headings, code, tables, or real list. */
function isThinReply(text: string): boolean {
  return text.length <= 260 && !RICH_STRUCTURE_RE.test(text) && (text.match(LIST_ITEM_RE)?.length ?? 0) < 2;
}

/** The reply reached by walking back from `index` past reasoning and whatever `skip` accepts. */
function replyBefore(entries: ReadonlyArray<TurnFoldReplyEntry>, index: number, skip: (entry: TurnFoldReplyEntry) => boolean): AssistantReply | null {
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    const entry = entries[cursor]!;
    if (entry.kind === 'reasoning' || skip(entry)) continue;
    return entry.kind === 'assistant' ? entry : null;
  }
  return null;
}

/**
 * Replies a collapsed turn keeps visible besides its last one: the reply
 * before an answered question, and the answer a short sign-off followed.
 */
export function selectRetainedTurnFoldAssistantIds(entries: ReadonlyArray<TurnFoldReplyEntry>): ReadonlySet<string> {
  const retained = new Set<string>();
  for (const [index, entry] of entries.entries()) {
    if (entry.kind !== 'question-answer') continue;
    const reply = replyBefore(entries, index, () => false);
    if (reply !== null) retained.add(reply.id);
  }

  const terminalIndex = entries.findLastIndex((entry) => entry.kind === 'assistant');
  const terminal = entries[terminalIndex];
  if (terminal?.kind !== 'assistant') return retained;
  const terminalText = terminal.text.trim();
  if (!isThinReply(terminalText)) return retained;
  let housekeepingTools = 0;
  const reply = replyBefore(entries, terminalIndex, (skipped) => {
    if (skipped.kind === 'assistant') return skipped.text.trim().length < MIN_ANSWER_LENGTH;
    if (!toolMatches(skipped, HOUSEKEEPING_TOOL_RE)) return false;
    housekeepingTools += 1;
    return housekeepingTools <= MAX_HOUSEKEEPING_TOOLS;
  });
  if (reply === null) return retained;
  const text = reply.text.trim();
  if (text.length >= terminalText.length * 1.5 && !isShortInterimNarration(text)) retained.add(reply.id);
  return retained;
}
