/** Where a conversation's parts live on the hub, for the chat and the routes alike. */

/** Where a conversation's parts live, from the hub's root. */
export const SPROUT_API = '/api/sprout/conversations';

/** Where a conversation's file is read from. */
export const attachmentPath = (conversationId: string, id: string): string => `${SPROUT_API}/${encodeURIComponent(conversationId)}/attachments/${encodeURIComponent(id)}`;

/** Where a page Sprout drew is read from: the call that drew it. */
export const pagePath = (conversationId: string, call: string): string => `${SPROUT_API}/${encodeURIComponent(conversationId)}/pages/${encodeURIComponent(call)}`;

/** Where a conversation is forked after one of its turns: a POST makes the copy, or a side chat beside it. */
export const forkPath = (conversationId: string): string => `${SPROUT_API}/${encodeURIComponent(conversationId)}/fork`;

/** Where the questions a conversation put before its person are read, as they stand now (asked.ts). */
export const questionsPath = (conversationId: string): string => `${SPROUT_API}/${encodeURIComponent(conversationId)}/questions`;

/** Where the news a chief of staff's conversation has for its person is read (chief-news.ts). */
export const newsPath = (conversationId: string): string => `${SPROUT_API}/${encodeURIComponent(conversationId)}/news`;

/** Where the builders a conversation started are read, for its Lineage (builders.ts). */
export const buildersPath = (conversationId: string): string => `${SPROUT_API}/${encodeURIComponent(conversationId)}/builders`;

/** Where the rows a conversation's live cards answered are read as one Excel file, a sheet for each call named (ORC-0085). */
export const rowsPath = (conversationId: string, calls: readonly string[]): string => `${SPROUT_API}/${encodeURIComponent(conversationId)}/rows.xlsx?${calls.map((c) => `call=${encodeURIComponent(c)}`).join('&')}`;
/** Where that Excel file is saved into the person's own files. */
export const rowsSavePath = (conversationId: string): string => `${SPROUT_API}/${encodeURIComponent(conversationId)}/rows/save`;

/** Where a person at a limit asks the admins for more. */
export const askMorePath = '/api/sprout/ask-more';

/** Where what the organization says to a person on their first day is read. */
export const firstDayPath = '/api/sprout/first-day';
export interface FirstDay {
  /** The organization's note, until the person's first answer. */
  readonly welcome?: string;
  /** Things to try, until their first day is over. */
  readonly try: readonly string[];
}

/** The icon of a site a conversation read a page of. */
export const siteIconPath = (conversation: string, site: string): string => `${SPROUT_API}/${encodeURIComponent(conversation)}/site-icons/${encodeURIComponent(site)}`;
