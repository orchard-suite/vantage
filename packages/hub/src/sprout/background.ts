/**
 * A turn the person sent to the background (ORC-0071 point 6): it runs on
 * the budget its card set, in a seat Graft holds to it, and it never waits
 * for its person. It ends when the work is done, when the budget is spent,
 * or when it needs them, and its answer says which.
 */
import { ASK_TOOLS } from './translate.ts';

/** Why a background turn may not call `tool`, which waits for its person; none for any other tool. */
export function awayAsk(tool: string): string | undefined {
  if (!ASK_TOOLS.has(tool)) return undefined;
  return 'This turn runs in the background, and its person is not here to answer. Do not ask: stop now, and end your answer with what you did and what you need from them. They answer in the conversation.';
}
