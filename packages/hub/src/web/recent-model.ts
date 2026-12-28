/** What Recent holds (VAN-5075 point 4, and a person's own files by VAN-5028 point 12), for the hub that keeps it and the rail that draws it. */
import type { DocumentForm } from '../documents/form.ts';

export type RecentKind = 'item' | 'record' | 'doc' | 'file';

/** One thing in Recent, as the rail draws it. */
export interface RecentThing {
  readonly kind: RecentKind;
  readonly id: string;
  /** Its short label: a key or a citation, else the document's name. */
  readonly label: string;
  readonly title: string;
  readonly href: string;
  /** A document's form, which picks its icon. */
  readonly form?: DocumentForm;
  /** The slug of the space that holds it, which gives its tile's color; none for a person's own file. */
  readonly space?: string;
  /** When it was opened last. */
  readonly at: string;
}

/** How many things Recent holds. */
export const RECENT_KEPT = 30;
