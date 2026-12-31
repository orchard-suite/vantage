/** What a page hands the roadmap surface, and what the surface tells it back. */
import type { RoadmapLook } from '@vantage/model';
import type { BarLook } from './look-bar.ts';
import type { Picks } from './pick.ts';

/** What the surface draws: a roadmap look, or on Orchestrate the running plan, which the page draws itself. */
export type SurfaceLook = RoadmapLook | 'plan';

export interface SurfaceOptions {
  /** The title in the bar: the view's, or the kind's name. */
  readonly title?: string;
  /** What it opens on: the schedule, the ranked list, the timeline, one initiative's path, the flow of waits, or a lineup's lanes; in the plan look the page draws the running plan, and the surface only its bar. */
  readonly look: SurfaceLook;
  /** Told when the reader switches the look, so a page can keep it in its address. */
  readonly onLook?: (look: BarLook) => void;
  /** The initiative a path follows, or the one the timeline opens on. */
  readonly outcome?: string;
  /** The page's picks: each open card, row, and bar carries a box for its acts on many items. */
  readonly picks?: Picks;
  /** A view of a list (VAN-3168): the list's tabs switch the look, so the bar shows no switch, and Ranked shows only this kind's items. */
  readonly view?: { readonly kind?: string };
  /** Told when the reader opens an initiative's path or goes back, so a page can keep it in its address. */
  readonly onOutcome?: (key: string | undefined) => void;
  /** The kind it opens narrowed to, by its address (VAN-3051): a level opens the timeline, unless the flow shows. */
  readonly level?: string;
  /** Told when the reader picks a level, or goes back to every level, so a page can keep it in its address. */
  readonly onLevel?: (level: string | undefined) => void;
  /** The field its lanes open on (VAN-3050); none for a lane per epic. */
  readonly lanes?: string;
  /** Told when the reader reads the lanes by another field, or by epic again. */
  readonly onLanes?: (field: string | undefined) => void;
  /** On a map, the place opened to its initiatives (VAN-3126). */
  readonly place?: string;
  /** Told when the reader opens a place or goes back to every place. */
  readonly onPlace?: (id: string | undefined) => void;
  /** A page's own bar: the look bar joins it, so the page spends one row on controls. */
  readonly barAt?: HTMLElement;
  /** What the find opens on: words a key or a title holds, or a query in the words every list bar takes (VAN-3042). */
  readonly find?: string;
  /** Told when the reader changes the find, so a page can keep it in its address. */
  readonly onFind?: (text: string | undefined) => void;
  /** An item whose start sheet opens once the schedule is read: an initiative whole, a part from the top of its initiative (VAN-5063). */
  readonly start?: string;
  /** Told when that sheet closes, so a page can drop the start from its address and a reload opens no sheet. */
  readonly onStarted?: () => void;
}
