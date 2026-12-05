/**
 * The Room's words and limits (VAN-5017), pure so the hub's model and the
 * app's page read the same ones: the classes the work bar counts, how many
 * cards and rows each part shows, and what each document form is called.
 */
import type { DocumentForm } from '../documents/form-words.ts';

export const CLASSES = ['not-started', 'in-progress', 'done', 'parked'] as const;
export type RoomClass = (typeof CLASSES)[number];

export const CLASS_WORD: Record<RoomClass, string> = { 'not-started': 'not started', 'in-progress': 'in progress', done: 'done', parked: 'parked' };

/** How far back Decided lately looks. */
export const DECIDED_DAYS = 14;
/** How many rows Next and Decided lately show. */
export const LANE = 6;
/** How many of a member's items the Room shows before it sends the reader to the board. */
export const SHOWN = 4;
/** How many top goals the Room shows before it sends the reader to the goals page. */
export const GOALS_SHOWN = 8;
/** How many faces the header shows. */
export const FACES = 8;

/** How a scope card names its axis: its label for a screen reader, and the verb before its name. */
export const SCOPE_AXIS = { owner: ['Area', 'Part of'], program: ['Program', 'Serves'] } as const;

export const FORM_ICON = { diagram: 'diagram', pages: 'book', deck: 'play', roadmap: 'road', kind: 'road', style: 'gear' } as const satisfies Record<DocumentForm, string>;
export const FORM_WORD: Record<DocumentForm, string> = { diagram: 'Diagram', pages: 'Pages', deck: 'Deck', roadmap: 'Roadmap', kind: 'Work type', style: 'Style' };
