/** The day's news in a chief of staff's conversation (chief-news.ts), in the shape the app and the server share. */
import type { NewsLine } from '../tracking/wake-words.ts';

/** One thing that happened, or that waits on the person, in one line. */
export interface ChiefLine {
  readonly what: Exclude<NewsLine['what'], 'chat'>;
  readonly key: string;
  /** The item's title, or the question in the line that asks it. */
  readonly text: string;
}

export interface ChiefNews {
  /** What waits on the person first, the newest first, then what stopped or shipped, the newest first. */
  readonly lines: readonly ChiefLine[];
  /** When the newest news came; none when none did. */
  readonly at?: string;
}
