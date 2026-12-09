// upstream: t3code timeline.compaction@67bcb9f534a8b47e70216b15a085c615296f94b3
/**
 * What the conversation says where its context was compacted: earlier
 * messages were summed up to make room, and how much room that made.
 */
import type { EntryOf } from '../state/conversation.ts';

export interface CompactionLine {
  /** The whole line as a screen reader says it. */
  readonly label: string;
  readonly title: string;
  /** How much the context held before and after, when the hub knows both. */
  readonly tokens: { readonly before: string; readonly after: string } | null;
}

const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

/** A count of tokens in a few characters: `940`, `24K`, `182.4K`, `1.2M`. */
export function formatTokenCount(tokens: number): string {
  return compact.format(Math.max(0, Math.round(tokens)));
}

export function compactionLine(entry: Pick<EntryOf<'compacted'>, 'trigger' | 'before' | 'after' | 'quiet'>): CompactionLine {
  const title = entry.quiet ? 'Compacted while quiet, before its cache ran out' : entry.trigger === 'manual' ? 'You compacted the context' : 'Context compacted';
  if (entry.after === undefined) return { label: title, title, tokens: null };
  const tokens = { before: formatTokenCount(entry.before), after: formatTokenCount(entry.after) };
  return { label: `${title} ${tokens.before} → ${tokens.after} tokens`, title, tokens };
}
