/**
 * Answers a preferences or admin page: its view, beside its nav
 * (settings-model.ts), with Preferences first in the breadcrumb. An admin
 * page's breadcrumb runs Admin, its line in the menu, then any steps past it.
 */
import type { DeskCount } from './rail-badges.ts';
import type { Context } from 'hono';
import type { AppContext } from '../context.ts';
import type { HubEnv } from './env.ts';
import type { Principal } from '../auth/principal.ts';
import type { View } from './views.ts';
import { memberWorkspaces, type AccessibleWorkspace } from '../authz.ts';
import { sendPage, type Crumb, type PageAction } from './app-page.ts';
import { can, opensHub, ROLE_WORDS, ROOM_ROLES } from '../roles.ts';
import { adminCounts } from './admin-counts.ts';
import { adminLineAt, CONTROL_ROOM, type AdminCount, type AdminPage, type SettingsNavModel, type SettingsOn, type SettingsSection } from './settings-model.ts';

/** How many owned spaces the nav names before it says how many more. */
const NAV_SPACES = 6;

/** The team spaces the reader owns, by name: the ones whose settings are theirs to change. */
export function ownedTeamSpaces(workspaces: readonly AccessibleWorkspace[], userId: string): AccessibleWorkspace[] {
  return workspaces.filter((w) => w.kind === 'team' && w.owner_user_id === userId).sort((a, b) => a.name.localeCompare(b.name));
}

export interface SettingsPlace {
  readonly on: SettingsOn;
  readonly sections?: readonly SettingsSection[];
  /** The space whose settings these are, when the reader does not own it. */
  readonly space?: { readonly slug: string; readonly name: string };
  readonly wide?: boolean;
  /** An admin room the reader reads and acts in none of (VAN-2034): what the page says of it. */
  readonly reads?: string;
}

export function settingsNavModel(workspaces: readonly AccessibleWorkspace[], p: Pick<Principal, 'userId'>, o: SettingsPlace, admin?: { readonly at?: string; readonly leads?: true; readonly counts: Readonly<Record<string, AdminCount>> }): SettingsNavModel {
  const owned = ownedTeamSpaces(workspaces, p.userId);
  const shown = owned.slice(0, NAV_SPACES).map((w) => ({ slug: w.slug, name: w.name }));
  const open = 'space' in o.on ? o.on.space : undefined;
  if (open && !shown.some((w) => w.slug === open)) {
    const w = owned.find((x) => x.slug === open) ?? o.space;
    if (w) shown.push({ slug: w.slug, name: w.name });
  }
  return { on: o.on, sections: o.sections ?? [], spaces: shown, more: owned.length - Math.min(owned.length, NAV_SPACES), wide: o.wide ?? false, ...(o.reads ? { reads: o.reads } : {}), ...admin };
}

export interface SettingsPage extends SettingsPlace {
  readonly title: string;
  /** The steps after Preferences, by default the title alone; on an admin page, the steps past its line in the menu. */
  readonly crumbs?: readonly Crumb[];
  readonly actions?: readonly PageAction[];
  readonly view: View;
}

export async function sendSettings(ctx: AppContext, c: Context<HubEnv>, p: Principal, o: SettingsPage, desk?: DeskCount): Promise<Response> {
  const [spaces, counts] = await Promise.all([memberWorkspaces(ctx.db, p), 'admin' in o.on ? (opensHub(p) ? adminCounts(ctx, p) : {}) : undefined]);
  const line = adminLineAt(c.req.path);
  const settings = settingsNavModel(spaces, p, o, counts ? { counts, ...(opensHub(p) ? {} : { leads: true as const }), ...(line ? { at: line.href } : {}) } : undefined);
  const menu = 'account' in o.on && o.on.account === 'menu';
  // An admin page's trail starts at Admin (adminCrumbs); every other page's at Preferences.
  const crumbs: Crumb[] = menu ? [{ label: 'Preferences' }] : 'admin' in o.on ? adminCrumbs(c.req.path, o.crumbs) : [{ label: 'Preferences', href: '/settings' }, ...(o.crumbs ?? [{ label: o.title }])];
  return sendPage(ctx, c, { title: o.title, place: { kind: 'admin' in o.on ? 'admin' : 'account' }, crumbs, ...(o.actions ? { actions: o.actions } : {}), settings, view: o.view }, desk);
}

/** The first step of every admin page's breadcrumb: Admin, which opens on the Control room. */
export const ADMIN_CRUMB: Crumb = { label: 'Admin', href: CONTROL_ROOM.href };

/** An admin page's breadcrumb: Admin, the page's line in the menu, then the steps past it, such as a space. */
export function adminCrumbs(path: string, past: readonly Crumb[] = []): Crumb[] {
  const line = adminLineAt(path);
  return [ADMIN_CRUMB, ...(line ? [past.length ? { label: line.label, href: line.href } : { label: line.label }] : []), ...past];
}

/** What an admin room says to a reader who reads it and acts in none of it (VAN-2034). */
export const readsOnly = (on: AdminPage): string => `You read this room. A ${ROLE_WORDS[ROOM_ROLES[on].act]} changes it.`;

/** Answers an admin page under its section, wide; a reader who does not act in the room gets it read only. */
export const sendAdmin = (ctx: AppContext, c: Context<HubEnv>, p: Principal, on: AdminPage, title: string, view: View, past: readonly Crumb[] = []): Promise<Response> =>
  sendSettings(ctx, c, p, { title, on: { admin: on }, crumbs: past, wide: true, view, ...(can(p, on, 'act') ? {} : { reads: readsOnly(on) }) });
