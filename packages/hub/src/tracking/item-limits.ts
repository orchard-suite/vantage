/** The limits on what one item holds, beside the fold that reads them (state.ts). */
/** The longest question an item asks a person: the ask and its link, what it does, its risk, and what follows, in short Markdown paragraphs (VAN-0010). */
export const QUESTION_MAX = 600;
/** How long a claim lasts unless the claimant renews it. */
export const CLAIM_MINUTES = 20;
/** The longest note; a longer text is a file on the item. */
export const NOTE_MAX = 4_000;
/** The longest comment copied from another tracker, which is someone else's words, a whole mail among them, and is kept whole. */
export const COPIED_NOTE_MAX = 100_000;
/** The longest text label: room for a list of values joined by the list separator, never a document. */
export const LABEL_TEXT_MAX = 1_000;
/** What joins the values of a field with several (a tracker's Labels or Components) into one text label, in the tracker's order. */
export const LIST_SEPARATOR = ', ';
/** The longest stored title: room for a title copied from another tracker or system, which is someone else's words. */
export const TITLE_MAX = 200;
export { RUN_TEXT_MAX, RUN_TEXT_RULE, WRITTEN_TITLE_MAX, WRITTEN_TITLE_RULE } from '@vantage/model/too-long';
