/**
 * The Overview's words and limits (VAN-5017, VAN-5044), pure so the hub's
 * model and the app's page read the same ones: the classes it counts, how
 * far back it looks, how many rows each part shows, and what each document
 * form is called.
 */
import type { DocumentForm } from '../documents/form-words.ts';

export const CLASSES = ['not-started', 'in-progress', 'done', 'parked'] as const;
export type RoomClass = (typeof CLASSES)[number];

export const CLASS_WORD: Record<RoomClass, string> = { 'not-started': 'not started', 'in-progress': 'in progress', done: 'done', parked: 'parked' };

/** How far back Decided looks: this week. */
export const DECIDED_DAYS = 7;
/** How far back the story counts what shipped. */
export const SHIPPED_DAYS = 14;
/** How far back How long work takes looks, and then as far again to compare. */
export const LEAD_DAYS = 30;
/** How many rows Next, Decided, and Agents on it show. */
export const LANE = 6;

/** How a scope card names its axis: its label for a screen reader, and the verb before its name. */
export const SCOPE_AXIS = { owner: ['Area', 'Part of'], program: ['Program', 'Serves'] } as const;

export const FORM_ICON = { diagram: 'diagram', board: 'sticky', pages: 'book', guide: 'book', deck: 'play', roadmap: 'road', kind: 'road', style: 'gear' } as const satisfies Record<DocumentForm, string>;
export const FORM_WORD: Record<DocumentForm, string> = { diagram: 'Diagram', board: 'Whiteboard', pages: 'Pages', guide: 'Guide', deck: 'Deck', roadmap: 'Roadmap', kind: 'Work type', style: 'Style' };
