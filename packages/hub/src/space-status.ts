/**
 * How a space is going, as its owner says it (VAN-5044 point 5): a health
 * word and a short story, kept in the space's settings as `status`. The
 * Overview shows them; until the owner sets one, the hub drafts it.
 */
import type { Grade } from './program/rollup.ts';

export const HEALTH_WORDS = ['on track', 'watch', 'at risk'] as const satisfies readonly Grade[];
export const HEALTH_WORD: Readonly<Record<Grade, string>> = { 'on track': 'On track', watch: 'Needs watching', 'at risk': 'At risk' };
/** The longest story an owner may write. */
export const STORY_MAX = 600;

/** What the space's owner set, kept in its settings as `status`. */
export interface SetStatus {
  readonly word?: Grade;
  readonly story?: string;
  /** Who set it, by user id, and when. */
  readonly by: string;
  readonly on: string;
}

/** The owner's word and story from a space's settings, when they set one. */
export function statusOf(settings: Readonly<Record<string, unknown>>): SetStatus | undefined {
  const s = settings['status'];
  if (!s || typeof s !== 'object') return undefined;
  const o = s as Record<string, unknown>;
  const word = HEALTH_WORDS.find((w) => w === o['word']);
  const story = typeof o['story'] === 'string' && o['story'] ? o['story'] : undefined;
  if (!word && !story) return undefined;
  return { ...(word ? { word } : {}), ...(story ? { story } : {}), by: String(o['by'] ?? ''), on: String(o['on'] ?? '') };
}
