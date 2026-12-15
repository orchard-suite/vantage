/**
 * The tabs beside Today and one dashboard's page (VAN-5058 as VAN-5059
 * points 5 and 11 amend it). Today is always the first tab; the person's
 * own dashboards follow, then the shared ones from the spaces they belong
 * to, each a tab only the space's owner changes. Types only: the hub
 * builds them and the app draws them.
 */
import type { WidgetSlot } from './today-model.ts';

export interface DashboardTab {
  /** `<workspace>/<slug>`: what the hidden list and the pin menu name it by. */
  readonly ref: string;
  readonly name: string;
  readonly href: string;
  /** The space it is shared from, for a shared tab. */
  readonly space?: string;
}

export interface HomeTabs {
  readonly own: readonly DashboardTab[];
  /** From the spaces the person belongs to, after their own, each under its space's name. */
  readonly shared: readonly DashboardTab[];
  /** Shared ones the person hid, each a press from showing again. */
  readonly hidden: readonly DashboardTab[];
  /** The spaces the person owns, where a new dashboard is shared with every member. */
  readonly spaces: readonly { readonly slug: string; readonly name: string }[];
}

export interface DashboardBoard {
  readonly ref: string;
  readonly workspace: string;
  readonly slug: string;
  readonly name: string;
  /** The space it is shared from, when it is not the reader's own. */
  readonly space?: string;
  /** Whether the reader changes it: its workspace's owner. */
  readonly canEdit: boolean;
  /** The version a change sends back. */
  readonly version: string;
  readonly widgets: readonly WidgetSlot[];
}

export interface DashboardModel {
  readonly at: string;
  readonly tabs: HomeTabs;
  readonly board: DashboardBoard;
}
