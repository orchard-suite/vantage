/**
 * The home page: the Inbox (inbox.ts, VAN-5010) and the comments that
 * mention the reader. A first run, with nothing in the Inbox and no
 * document, shows how to get the first diagram in. Every document is the
 * Library's (library-page.ts); search is its own page (search-page.ts).
 */
import type { Viewing } from './view-as-banner.ts';
import type { ShellNav } from './shell-data.ts';
import type { ReaderTheme } from '../theme.ts';
import type { AgentSetup } from '../agents.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import type { HomeDocument } from './home-data.ts';
import { escapeHtml } from './html.ts';
import type { FavoriteState } from '../favorites/model.ts';
import { appPage, type FramePlace, type FrameWorkspace } from './frame.ts';
import { ico } from './icons.ts';
import { starters } from './starters.ts';
import { mentionsSection } from './mentions-page.ts';
import type { MentionItem } from '../mentions.ts';
import { RULE_SCRIPT } from './decisions-page.ts';
import { WORK_SCRIPT } from './work-page.ts';
import { COMMENT_SCRIPT } from './record-page.ts';
import { inboxBody, inboxEmpty, INBOX_SCRIPT, type InboxModel } from './inbox.ts';
import { LIVE_SCRIPT } from './live-page.ts';
import { APPROVAL_SCRIPT } from './approval-page.ts';
import { LIBRARY_SCRIPT, isMine, plural, spaceName } from './library.ts';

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

export interface HomeModel {
  readonly nonce: string;
  readonly csrf?: string;
  readonly user: HomeUser;
  readonly workspaces: readonly AccessibleWorkspace[];
  readonly documents: readonly HomeDocument[];
  readonly place: FramePlace;
  readonly agents: AgentSetup;
  readonly now?: number;
  /** On the Mentions page: the comments that name the reader. */
  readonly mentions?: readonly MentionItem[];
  /** On the Inbox: what waits on the reader, their agents at work, and what reached them lately. */
  readonly inbox?: InboxModel;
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
    if (!isMine(w, userId)) shared++;
  }
  const spaces = [...workspaces]
    .sort((a, b) => Number(isMine(b, userId)) - Number(isMine(a, userId)) || a.name.localeCompare(b.name))
    .map((w) => ({ slug: w.slug, name: spaceName(w, userId), count: counts.get(w.id) ?? 0, ...(w.mirror_live ? { mirror: true } : {}), ...(w.sister_id && byId.has(w.sister_id) ? { sister: byId.get(w.sister_id)!.slug } : {}) }));
  return { spaces, shared, starred };
}

/** The examples as cards with their first view; choosing one opens it in the new diagram page. */
function examples(own: AccessibleWorkspace): string {
  const list = starters().filter((s) => s.id !== 'blank');
  if (!list.length) return '';
  const cards = list.map((s) => `<li><a class="tile ex-card" href="/new?in=${encodeURIComponent(own.slug)}&amp;from=${encodeURIComponent(s.id)}"><div class="art"><img src="/starters/${encodeURIComponent(s.id)}.svg" alt="" loading="lazy" decoding="async"></div><div class="words"><b>${escapeHtml(s.title)}</b><span>${escapeHtml(s.blurb)}</span><span class="views">${plural(s.views, 'view')}</span></div></a></li>`).join('');
  return `<section class="examples" id="examples" aria-labelledby="ex"><div class="lib-head"><h2 id="ex">Start from an example</h2><span>Each one is a real file you can copy and change</span></div><ul class="ex-grid">${cards}</ul></section>`;
}

function firstRun(m: HomeModel, own: AccessibleWorkspace | undefined): string {
  return `<section class="first plus" aria-labelledby="first"><div class="copy"><h1 id="first">Nothing here yet.</h1><p>Start with what you know: a decision, a standard, or a picture of your system. Write it, import it, or let an agent do it.</p>
<span class="f-hint">Or let an agent write it:</span><ol>${m.agents.ways.length ? `<li>Pick your assistant under Connect an agent, at the foot of the sidebar, and set it up once.</li>` : `<li>Copy this hub's MCP address from the sidebar.</li><li>Add it to your agent.</li>`}<li>Ask it to record a decision or draw your system. It shows up here.</li></ol>
<div class="acts">${own ? `<a class="btn primary lg" href="/new?in=${encodeURIComponent(own.slug)}">${ico('plus')}Start a diagram</a><a class="btn lg" href="/import/${encodeURIComponent(own.slug)}">${ico('import')}Import a drawing</a>` : ''}${m.agents.ways.length ? '' : `<button class="btn${own ? '' : ' primary'} lg" type="button" data-copy="${escapeHtml(m.agents.mcpUrl)}" aria-label="Copy the MCP address">${ico('copy')}Copy the MCP address</button>`}<a class="btn lg" href="/api">Use the API</a></div></div>
<div class="art" aria-hidden="true"><i></i><i></i><i></i></div></section>`;
}

export function homeHtml(m: HomeModel): string {
  const now = m.now ?? Date.now();
  const byId = new Map(m.workspaces.map((w) => [w.id, w]));
  const all = m.documents.filter((d) => byId.has(d.workspaceId));
  const { spaces, shared, starred } = frameWorkspaces(m.workspaces, all, m.user.id);
  const writable = m.workspaces.filter((w) => w.role === 'author');
  const own = writable.find((w) => isMine(w, m.user.id)) ?? writable[0];

  let body: string;
  let title = 'Vantage';
  if (m.place.kind === 'mentions') {
    body = mentionsSection(m.mentions ?? [], now);
    title = 'Mentions';
  } else if (m.inbox && !(inboxEmpty(m.inbox, now) && !all.length)) {
    const names = new Map(m.workspaces.map((w) => [w.slug, spaceName(w, m.user.id)]));
    body = inboxBody(m.inbox, now, (slug) => names.get(slug) ?? slug);
    title = 'Inbox';
  } else {
    body = `${firstRun(m, own)}${own ? examples(own) : ''}`;
  }
  const toast = '<div class="toast toast-float" id="toast" role="status" hidden><span></span></div>';
  body = `${body}${toast}`;
  return appPage(
    { title, nonce: m.nonce, ...(m.csrf ? { csrf: m.csrf } : {}), user: m.user, workspaces: spaces, sharedCount: shared, starredCount: starred, place: m.place, agents: m.agents, body },
    LIBRARY_SCRIPT + (m.inbox ? INBOX_SCRIPT + RULE_SCRIPT + WORK_SCRIPT + COMMENT_SCRIPT + APPROVAL_SCRIPT + LIVE_SCRIPT : ''),
  );
}
