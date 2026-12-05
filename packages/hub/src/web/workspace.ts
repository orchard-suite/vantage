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
import { escapeHtml } from './html.ts';
import { appPage } from './frame.ts';
import { frameWorkspaces, type HomeUser } from './home.ts';
import { workTab, type WorkTabModel } from './work-page.ts';
import { ROADMAP_LOADER } from './work-views.ts';
import { BULK_SCRIPT, SAVE_QUERY_SCRIPT } from './work-bulk.ts';
import { LIBRARY_SCRIPT, spaceName } from './library.ts';
import { analyticsHref, analyticsHtml, type AnalyticsView } from './analytics-page.ts';
import { JOURNAL_SCRIPT, journalTab, type JournalView } from './journal-page.ts';
import { keepsJournal } from '../journal/text.ts';
import type { Crumb, FrameNode } from './frame.ts';
import type { IconName } from './icons.ts';
import { workCrumbs, workHead, workTabs, viewsOf, type HeadKind } from './work-head.ts';
import { LIST_SCRIPT } from './list/script.ts';
import { VIEW_TEXT } from './list/display.ts';
import { dayText } from '../day.ts';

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
  readonly tab: WorkspaceTab;
  readonly agents: AgentSetup;
  /** How many tracked items the workspace's kinds hold; the Work tab shows when it holds a kind. */
  readonly workCount?: number;
  readonly work?: WorkTabModel;
  /** The Analytics tab (VAN-3081): a week of the counted facts of the workspace's items, beside Work. */
  readonly analytics?: AnalyticsView;
  /** The kind the Analytics tab was opened from, so it wears that kind's head. */
  readonly analyticsKind?: HeadKind;
  /** The scope the workspace belongs to, with its profile; absent when it belongs to the whole estate. */
  readonly scope?: WorkspaceScope;
  /** The program the workspace serves, with its profile; absent when it serves none. */
  readonly program?: WorkspaceScope;
  /** The Journal tab (VAN-3083): the day open, its versions, and the month's calendar. */
  readonly journal?: JournalView;
  /** Its tracker mirror, its sister, and the mirrors under it (VAN-3076). */
  readonly source?: MirrorView;
  readonly now?: number;
}


function tabUrl(ws: AccessibleWorkspace, tab: WorkspaceTab): string {
  return `/w/${encodeURIComponent(ws.slug)}?tab=${tab}`;
}


/** How the page names each axis a scope reaches the workspace on (VAN-3017). */
export function workspaceHtml(m: WorkspaceModel): string {
  const ws = m.workspace;
  const name = spaceName(ws, m.user.id);
  const source = m.source;
  const lock = source ? lockLine(ws, source) : '';
  const parts: [WorkspaceTab, string, IconName, number | undefined][] = [
    ...(keepsJournal(ws) ? [['journal', 'Journal', 'book', undefined] as [WorkspaceTab, string, IconName, undefined]] : []),
    ...(m.workCount !== undefined ? [['work', 'Work', 'road', m.workCount] as [WorkspaceTab, string, IconName, number], ['analytics', 'Analytics', 'chart', undefined] as [WorkspaceTab, string, IconName, undefined]] : []),
  ];
  const node: FrameNode = m.tab === 'work' ? (m.work?.current ? `work:${m.work.current.prefix}` : 'work') : m.tab === 'analytics' && m.analyticsKind ? `work:${m.analyticsKind.prefix}` : `part:${m.tab}`;
  const here = parts.find(([id]) => id === m.tab)?.[1] ?? 'Settings';
  // The work views and their analytics name the kind and the view after the space (VAN-5017).
  const workKind = m.tab === 'work' ? m.work?.current : m.tab === 'analytics' ? m.analyticsKind : undefined;
  const workHere = m.tab === 'work' ? (m.work?.all?.lineup ? 'Lineup' : m.work?.display ? VIEW_TEXT[m.work.display.view] : 'Work') : 'Analytics';
  const tail: Crumb[] = m.tab === 'work' || (m.tab === 'analytics' && workKind) ? workCrumbs(ws, workKind && { prefix: workKind.prefix, name: workKind.name }, workHere) : [{ label: here }];
  const crumbs: Crumb[] = [...(m.visiting ? [{ label: 'Admin', href: '/admin' }] : []), { label: name, href: `/w/${encodeURIComponent(ws.slug)}` }, ...tail];
  const analyticsHead = m.tab === 'analytics' && m.analytics ? workHead({ ...(workKind ? { kind: workKind } : {}), spaceName: name, words: `How work flows, week of ${dayText(m.analytics.answer.lens.week)}`, tabs: workTabs(ws, workKind, viewsOf(workKind), 'analytics') }) : '';
  const visit = m.visiting ? `<div class="banner"><span>You see this ${KIND_WORD[ws.kind]} as an org admin. It is not shared with you, so it stays out of your sidebar. Find it again in Admin, under Workspaces.</span></div>` : '';
  const partHead = `${visit}${lock}<header class="part-head"><h1>${escapeHtml(here)}</h1></header>`;
  const body = `${m.tab === 'work' ? visit + lock : m.tab === 'analytics' && analyticsHead ? `${visit}${lock}<div class="work-page">${analyticsHead}</div>` : partHead}${m.tab === 'work' && m.work ? workTab(ws, m.work) : m.tab === 'journal' && m.journal ? journalTab(m.journal, m.user.shell?.prefs['week.start']) : m.tab === 'analytics' && m.analytics ? analyticsHtml(m.analytics, analyticsHref({ zoom: ws.slug, base: tabUrl(ws, 'analytics') })) : ''}`;
  const toast = '<div class="toast toast-float" id="toast" role="status" hidden><span></span></div>';
  const { spaces, shared, starred } = frameWorkspaces(m.workspaces, m.documents, m.user.id);
  return appPage(
    { title: name, nonce: m.nonce, ...(m.csrf ? { csrf: m.csrf } : {}), user: m.user, workspaces: spaces, sharedCount: shared, starredCount: starred, place: m.visiting ? { kind: 'admin' } : { kind: 'workspace', slug: ws.slug }, agents: m.agents, crumbs, node, ...(startsProjects(ws, m.visiting === true, Boolean(source?.mirror)) ? { actions: [newProjectIn(ws.slug)] } : {}), body: `${body}${toast}` },
    LIBRARY_SCRIPT + (m.tab === 'journal' ? JOURNAL_SCRIPT : '') + (m.tab === 'work' ? ROADMAP_LOADER + BULK_SCRIPT + SAVE_QUERY_SCRIPT + LIST_SCRIPT : ''),
  );
}
