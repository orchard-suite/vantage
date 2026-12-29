/** What the hub answers of a thing Ask Sprout is pressed on, for the panel to open its conversation (VAN-5021 point 7). */
import type { ConversationSummary } from './contract.ts';

export const SPROUT_ABOUT_API = '/api/sprout/about';

export interface AskedChat {
  /** The thing's name, which its new conversation takes; none for an address that keeps no conversation of its own. */
  readonly title?: string;
  /** The person's conversation on it, put away or not; none before their first message on it. */
  readonly conversation?: ConversationSummary;
}
