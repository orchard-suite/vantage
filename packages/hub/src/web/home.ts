/**
 * Who reads a page the server still draws, and the frame's spaces with their
 * counts. Home is the Desk, the Welcome, or the start page, which the app
 * draws (desk-routes.ts, home-model.ts).
 */
import type { Viewing } from './view-as-banner.ts';
import type { ShellNav } from './shell-data.ts';
import type { ReaderTheme } from '../theme.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import type { HomeDocument } from './home-data.ts';
import type { FavoriteState } from '../favorites/model.ts';
import type { FrameWorkspace } from './frame.ts';
import { isMine, isOwn, spaceName } from './library.ts';

export interface HomeUser {
  readonly id: string;
  readonly name: string;
  /** Shown under their name in the sidebar's menu. */
  readonly email?: string;
  readonly signOut: boolean;
  readonly admin?: boolean;
  /** May make team workspaces: the sidebar offers the form. */
  readonly makesWorkspaces?: boolean;
  /** The look they picked; every page they open wears it. */
  readonly theme?: ReaderTheme;
  /** Their favorite workspaces and the organization's pins (VAN-5012); absent for a caller with none, such as an automation token. */
  readonly favorites?: FavoriteState;
  /** An org admin views the hub as this person (VAN-2019): the banner names them and offers the switcher and Exit. */
  readonly viewing?: Viewing;
  /** The reader's preferences, scope tree, and spaces, for the frame (shell-data.ts). */
  readonly shell?: ShellNav;
}

/** The sidebar's workspaces with their diagram counts, your own space first; and how many diagrams others shared. */
export function frameWorkspaces(workspaces: readonly AccessibleWorkspace[], documents: readonly HomeDocument[], userId: string): { spaces: FrameWorkspace[]; shared: number; starred: number } {
  const byId = new Map(workspaces.map((w) => [w.id, w]));
  const counts = new Map<string, number>();
  let shared = 0;
  let starred = 0;
  for (const d of documents) {
    const w = byId.get(d.workspaceId);
    if (!w) continue;
    if (d.starred) starred++;
    // A kind's definition is setup, never one of the space's documents (VAN-3068), so Docs counts what its list shows.
    if (d.form !== 'kind') counts.set(w.id, (counts.get(w.id) ?? 0) + 1);
    if (!isOwn(w, userId)) shared++;
  }
  const spaces = [...workspaces]
    .sort((a, b) => Number(isMine(b, userId)) - Number(isMine(a, userId)) || a.name.localeCompare(b.name))
    .map((w) => ({ slug: w.slug, name: spaceName(w, userId), count: counts.get(w.id) ?? 0, ...(w.mirror_live ? { mirror: true } : {}), ...(w.sister_id && byId.has(w.sister_id) ? { sister: byId.get(w.sister_id)!.slug } : {}) }));
  return { spaces, shared, starred };
}
