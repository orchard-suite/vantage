/**
 * The kinds of notification an item event makes. A mention in a note
 * shares its kind with a mention in a comment. A leaf with no imports, so
 * the notification settings may load it before the notices that make them.
 */
export const ITEM_NOTICE_KINDS = ['assigned', 'delegated', 'waiting', 'question', 'answered', 'mention', 'due-soon', 'overdue', 'lapsed', 'refused', 'insight', 'proof', 'request'] as const;
export type ItemNoticeKind = (typeof ITEM_NOTICE_KINDS)[number];
