/** The addresses and the header the hub and its app (VAN-5026) agree on. */

/** The header the app sends to ask a page for its model, and the page answers with. */
export const PAGE_HEADER = 'x-vantage-page';

/** The header a move in the Inbox sends with the page header, to read only the card it opens. */
export const CARD_HEADER = 'x-vantage-card';

/** Where the app reads the frame again, when something of the reader's moves. */
export const FRAME_PATH = '/api/app/frame';

/** The reader's own event stream: a word when something of theirs moves. */
export const PERSON_EVENTS_PATH = '/api/me/events';
