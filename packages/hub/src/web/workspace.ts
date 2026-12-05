/**
 * A workspace's parts at /w/:workspace?tab= (VAN-5010): its work, its
 * analytics, and its journal. Its members, connectors, publications,
 * settings, and activity are the space's settings (space-settings.ts).
 * Tabs are links (?tab=); every write goes through the same API routes and
 * checks as any client.
 */
import type { WorkspaceScope } from '../scopes/outline.ts';
import type { AccessibleWorkspace, WorkspaceKind } from '../authz.ts';
import type { MirrorView } from '../workspace-mirror.ts';
import { lockLine } from './mirror-view.ts';
import { newProjectIn, startsProjects } from './create.ts';
import type { AgentSetup } from '../agents.ts';
import type { HomeDocument } from './home-data.ts';
import { appPage } from './frame.ts';
import { frameWorkspaces, type HomeUser } from './home.ts';
import { workTab, type WorkTabModel } from './work-page.ts';
import { ROADMAP_LOADER } from './work-views.ts';
import { BULK_SCRIPT, SAVE_QUERY_SCRIPT } from './work-bulk.ts';
import { LIBRARY_SCRIPT, spaceName } from './library.ts';
import type { Crumb, FrameNode } from './frame.ts';
import { workCrumbs } from './work-head.ts';
import { LIST_SCRIPT } from './list/script.ts';
import { VIEW_TEXT } from './list/display.ts';

/** What a banner calls a space of each kind. */
export const KIND_WORD: Record<WorkspaceKind, string> = { personal: 'personal space', team: 'workspace', area: 'restricted area' };

/** The workspace page's parts; its members, connectors, publications, settings, and activity are the space's settings (space-settings.ts). */
export type WorkspaceTab = 'journal' | 'work' | 'analytics';

export interface WorkspaceModel {
  readonly nonce: string;
  readonly csrf?: string;
  readonly user: HomeUser & { readonly admin: boolean };
  readonly workspace: AccessibleWorkspace;
  readonly workspaces: readonly AccessibleWorkspace[];
  readonly documents: readonly HomeDocument[];
  /** An admin opened a workspace nobody shared with them: the page says so and sits under the admin console. */
  readonly visiting?: boolean;
  readonly agents: AgentSetup;
  readonly work?: WorkTabModel;
  /** The scope the workspace belongs to, with its profile; absent when it belongs to the whole estate. */
  readonly scope?: WorkspaceScope;
  /** The program the workspace serves, with its profile; absent when it serves none. */
  readonly program?: WorkspaceScope;
  /** Its tracker mirror, its sister, and the mirrors under it (VAN-3076). */
  readonly source?: MirrorView;
  readonly now?: number;
}


/** The Work tab: the views of a space's work, under the space's banner and lock line. */
export function workspaceHtml(m: WorkspaceModel): string {
  const ws = m.workspace;
  const name = spaceName(ws, m.user.id);
  const source = m.source;
  const lock = source ? lockLine(ws, source) : '';
  const node: FrameNode = m.work?.current ? `work:${m.work.current.prefix}` : 'work';
  // The work views name the kind and the view after the space (VAN-5017).
  const workKind = m.work?.current;
  const workHere = m.work?.all?.lineup ? 'Lineup' : m.work?.display ? VIEW_TEXT[m.work.display.view] : 'Work';
  const crumbs: Crumb[] = [...(m.visiting ? [{ label: 'Admin', href: '/admin' }] : []), { label: name, href: `/w/${encodeURIComponent(ws.slug)}` }, ...workCrumbs(ws, workKind && { prefix: workKind.prefix, name: workKind.name }, workHere)];
  const visit = m.visiting ? `<div class="banner"><span>You see this ${KIND_WORD[ws.kind]} as an org admin. It is not shared with you, so it stays out of your sidebar. Find it again in Admin, under Workspaces.</span></div>` : '';
  const body = `${visit}${lock}${m.work ? workTab(ws, m.work) : ''}`;
  const toast = '<div class="toast toast-float" id="toast" role="status" hidden><span></span></div>';
  const { spaces, shared, starred } = frameWorkspaces(m.workspaces, m.documents, m.user.id);
  return appPage(
    { title: name, nonce: m.nonce, ...(m.csrf ? { csrf: m.csrf } : {}), user: m.user, workspaces: spaces, sharedCount: shared, starredCount: starred, place: m.visiting ? { kind: 'admin' } : { kind: 'workspace', slug: ws.slug }, agents: m.agents, crumbs, node, ...(startsProjects(ws, m.visiting === true, Boolean(source?.mirror)) ? { actions: [newProjectIn(ws.slug)] } : {}), body: `${body}${toast}` },
    LIBRARY_SCRIPT + ROADMAP_LOADER + BULK_SCRIPT + SAVE_QUERY_SCRIPT + LIST_SCRIPT,
  );
}
