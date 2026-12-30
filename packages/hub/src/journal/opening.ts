/**
 * Who opened a turn: its person, or the hub in their place (JNL-5005). A
 * hub's prompt reads like a person's in a transcript, so a journal that
 * takes it for theirs says "I asked" for what nobody typed. Every prompt
 * the hub sends opens with one of these words.
 */
import { PLAN_REFRESHED } from '../sprout/plan-refresh.ts';
import { RUN_RESUMED, RUN_STARTED, STEP_OPENED } from '../sprout/about.ts';
import { ASK_IN_WORDS, ASK_ON_ITEM, unheard } from '../sprout/instructions.ts';

const openings = (): readonly string[] => ['Vantage: ', RUN_STARTED, RUN_RESUMED, STEP_OPENED, PLAN_REFRESHED];

/** A prompt without what the hub puts before it for an agent on its person's own machine: that its host relays no question, and how the chat shows its words. */
export function bare(prompt: string): string {
  const p = prompt.trim();
  const before = [ASK_IN_WORDS, ASK_ON_ITEM].find((x) => p.startsWith(x));
  return unheard(before ? p.slice(before.length).trim() : p);
}

/** Whether the hub wrote the prompt: a wake, an answer passed on, or a Start or a step the person pressed. */
export const openedByHub = (prompt: string): boolean => openings().some((x) => bare(prompt).startsWith(x));
