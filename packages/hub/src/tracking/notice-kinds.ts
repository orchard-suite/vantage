/**
 * The kinds of notification an item event makes. A mention in a note
 * shares its kind with a mention in a comment, and so does an answer to a
 * note or its settling. A leaf with no imports, so
 * the notification settings may load it before the notices that make them.
 */
export const ITEM_NOTICE_KINDS = ['assigned', 'delegated', 'waiting', 'question', 'answered', 'mention', 'note', 'due-soon', 'overdue', 'lapsed', 'refused', 'insight', 'proof', 'ended', 'request', 'target'] as const;
/** The kinds that tell of a run: a person with the item's card in front of them saw it happen, so none is sent to them. */
export const RUN_NOTICE_KINDS: readonly (typeof ITEM_NOTICE_KINDS)[number][] = ['question', 'waiting', 'ended', 'lapsed'];
export type ItemNoticeKind = (typeof ITEM_NOTICE_KINDS)[number];
