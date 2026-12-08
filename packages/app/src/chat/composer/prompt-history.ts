// upstream: t3code composer.history@e970d685347be2ea6cf8ab5715f292b8d9cbd909
/**
 * Arrow up brings back what the person wrote before, newest first, and
 * arrow down walks forward again to an empty box. A recalled message the
 * person then edits is a fresh draft: the arrows leave it alone.
 */
import { restoreTrailingTokenSpace } from './mentions.ts';

/** One earlier message, as the box can hold it again. */
export interface ComposerPromptHistoryEntry {
  readonly id: string;
  readonly prompt: string;
}

/** Where the box stands in the history: the entry it shows, and the text it was given. */
export interface ComposerPromptHistoryPosition {
  readonly entryId: string;
  readonly recalled: string;
}

export interface ComposerPromptHistoryStep {
  readonly position: ComposerPromptHistoryPosition | null;
  readonly prompt: string;
}

/** A message a person wrote on the conversation. */
export interface WrittenMessage {
  readonly id: string;
  readonly text: string;
}

/** A sent message's text as the box takes it back. */
export function recallableComposerPrompt(messageText: string): string {
  return restoreTrailingTokenSpace(messageText.trim());
}

/** The person's own messages, oldest first; one sent twice in a row is one entry, at its newest id. */
export function buildComposerPromptHistoryEntries(messages: readonly WrittenMessage[]): ComposerPromptHistoryEntry[] {
  const entries: ComposerPromptHistoryEntry[] = [];
  for (const message of messages) {
    const prompt = recallableComposerPrompt(message.text);
    if (prompt.length === 0) continue;
    const entry = { id: message.id, prompt };
    const previous = entries[entries.length - 1];
    if (previous && previous.prompt === prompt) {
      entries[entries.length - 1] = entry;
      continue;
    }
    entries.push(entry);
  }
  return entries;
}

function findActive(entries: readonly ComposerPromptHistoryEntry[], position: ComposerPromptHistoryPosition): number {
  const byId = entries.findIndex((entry) => entry.id === position.entryId);
  if (byId >= 0) return byId;
  return entries.findLastIndex((entry) => entry.prompt === position.recalled);
}

function recall(entry: ComposerPromptHistoryEntry): ComposerPromptHistoryStep {
  return { position: { entryId: entry.id, recalled: entry.prompt }, prompt: entry.prompt };
}

/** The next step through the history, or null when the arrow should move the caret as usual. */
export function stepComposerPromptHistory(input: {
  readonly direction: 'backward' | 'forward';
  readonly entries: readonly ComposerPromptHistoryEntry[];
  readonly position: ComposerPromptHistoryPosition | null;
  readonly currentPrompt: string;
}): ComposerPromptHistoryStep | null {
  const { entries, position, currentPrompt } = input;
  const activeIndex = position && position.recalled === currentPrompt ? findActive(entries, position) : -1;

  if (input.direction === 'backward') {
    if (activeIndex < 0 && currentPrompt.length > 0) return null;
    const entry = entries[activeIndex < 0 ? entries.length - 1 : activeIndex - 1];
    if (!entry) return null;
    return recall(entry);
  }

  if (activeIndex < 0) return null;
  const entry = entries[activeIndex + 1];
  if (!entry) return { position: null, prompt: '' };
  return recall(entry);
}
