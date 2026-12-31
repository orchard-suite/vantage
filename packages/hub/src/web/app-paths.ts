/** The addresses and the header the hub and its app (VAN-5026) agree on. */

/** The header the app sends to ask a page for its model, and the page answers with. */
export const PAGE_HEADER = 'x-vantage-page';

/** The header a page's model answers with: the hub's release, so an app older than the hub opens the page in full rather than draw a model it does not know. */
export const RELEASE_HEADER = 'x-vantage-release';

/** The header a move in the Inbox sends with the page header, to read only the card it opens. */
export const CARD_HEADER = 'x-vantage-card';

/**
 * The header a page answers with, and each write the app sends says back:
 * the place in the item feed the page was read at. The hub refuses a write
 * that rests on something changed after it (tracking/seen.ts).
 */
export const SEEN_HEADER = 'x-vantage-seen';

/** Where the app reads the frame again, when something of the reader's moves. */
export const FRAME_PATH = '/api/app/frame';

/** Where a pane inside another app asks what the reader's Sprout reads of theirs, so it offers only what works for them. */
export const OFFICE_READS_PATH = '/api/office/reads';

/** What the reader's Sprout reads: their own mail and calendar, and the organization's file store. */
export interface OfficeReads {
  readonly mail: boolean;
  readonly files: boolean;
}

/** The reader's own event stream: a word when something of theirs moves. */
export const PERSON_EVENTS_PATH = '/api/me/events';

/** Where the app says its reader has an item's card in front of them, and how often it says so again (notify/on-page.ts). */
export const ON_PAGE_PATH = '/api/me/on-page';
export const BEAT_MS = 30_000;

/** Sprout's panel beside another Orchard app's page (VAN-5030), the last page of the window that signs its reader in, and what that app asks before it draws its button. */
export const BESIDE_PAGE = '/beside';
export const BESIDE_SIGNED_IN = '/beside/signed-in';
export const BESIDE_API = '/api/sprout/beside';
/** The id of the panel's list of the apps it may stand beside. */
export const BESIDE_MEMBERS = 'vt-members';
/** What the sign-in window calls out on once it is through. */
export const SIGNED_IN_CHANNEL = 'vantage.signed-in';
