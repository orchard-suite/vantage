/**
 * First run (VAN-5017). A person with no team space and nothing saved
 * meets the Welcome instead of an empty Desk: the mission in one line and
 * three starting moves, until they skip it (their `welcome.seen`
 * preference) or have a space. A space that holds nothing yet opens on
 * what it can hold, each with its next move, instead of an empty Room.
 * Every move is a real page or a real API call; nothing here is drawn from
 * data the hub does not hold.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import type { AgentSetup } from '../agents.ts';
import type { HomeDocument } from './home-data.ts';
import { appPage } from './frame.ts';
import { frameWorkspaces, type HomeUser } from './home.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { markSvg } from '@vantage/render';
import { pageHeader, personLine } from './grammar.ts';
import { spaceSettingsHref } from './settings-nav.ts';
import type { Member } from './workspace-data.ts';
import type { Mine } from '../tracking/mine.ts';
import type { WorkspaceScope } from '../scopes/outline.ts';
import { accessPills, scopesHtml } from './workspace.ts';

interface Frame {
  readonly nonce: string;
  readonly csrf?: string;
  readonly user: HomeUser;
  readonly workspaces: readonly AccessibleWorkspace[];
  readonly documents: readonly HomeDocument[];
  readonly agents: AgentSetup;
}

/** What the Desk would show a reader: their work lists, what told them, and their mentions. */
export interface DeskHolds {
  readonly mine: Mine;
  readonly told: readonly unknown[];
  readonly mentions: readonly unknown[];
}

/** Whether a reader meets the Welcome: they never skipped it, may open no team space, have saved nothing, and nothing is on their Desk. */
export function firstRun(workspaces: readonly AccessibleWorkspace[], documents: readonly HomeDocument[], desk: DeskHolds, seen: boolean): boolean {
  const m = desk.mine;
  const lists = [m.owned, m.running, m.stopped, m.waiting, m.waiting.records, m.waiting.conflicts, m.watched, m.due];
  // A hub that reads another system's approvals shows them on every Desk, so that Desk is never empty.
  const elsewhere = m.elsewhere !== undefined;
  return !seen && workspaces.every((w) => w.kind === 'personal') && documents.length === 0 && lists.every((l) => l.total === 0) && !m.waiting.stale.length && !desk.told.length && !desk.mentions.length && !elsewhere;
}

function move(icon: string, title: string, text: string, acts: string, note: string, lead = false): string {
  return `<div class="st-move${lead ? ' lead' : ''}">${icon}<h3>${title}</h3><p>${text}</p><div class="ft">${acts}${note ? `<small>${note}</small>` : ''}</div></div>`;
}

/** Skipping writes the preference, then opens the Desk. */
const WELCOME_SCRIPT = `document.addEventListener('click',function(e){var b=e.target.closest('[data-skip-welcome]');if(!b)return;b.disabled=true;vtSend('PUT','/api/v1/me/prefs',{'welcome.seen':true}).then(function(){location.href='/'}).catch(function(){location.href='/'})});`;

export function welcomeHtml(f: Frame): string {
  const own = f.workspaces.find((w) => w.kind === 'personal');
  const into = own ? `?in=${encodeURIComponent(own.slug)}` : '';
  const body = `<div class="st-wel">
<div class="st-hero">${markSvg(64, 'wel')}<div><h1>Welcome to Vantage</h1><p>The organization's source of truth for intent, hierarchy, and exceptions. People and agents decide here, and the work shows what was decided.</p></div></div>
<div class="st-moves">
${move(`<span class="st-ic">${ico('floor', 14)}</span>`, 'Connect an agent', 'Your coding agent reads and writes here as you. It drafts the first diagrams and records from your repositories, and you approve them.', '<a class="btn primary" href="/settings/tokens#connect">Connect</a>', 'One command', true)}
${move(`<span class="st-ic">${ico('import', 14)}</span>`, 'Bring your work in', 'Import draw.io, Visio, Lucidchart, Ilograph, or Mermaid drawings; the hub reports what it read before it keeps anything. An agent brings a Jira or YouTrack project in the same way: a dry run first, then the items.', own ? `<a class="btn" href="/import/${encodeURIComponent(own.slug)}">Import a drawing</a>` : '', 'A report before anything is kept')}
${move(`<span class="st-ic">${ico('diagram', 14)}</span>`, 'Start a diagram', 'Write it as code or describe it to an agent. The layout is drawn for you, and boxes stay bound to what is real.', `<a class="btn" href="/new${into}">New diagram</a>`, '<span class="st-hint">Or press <kbd>C</kbd></span>')}
</div>
<p class="st-note">${f.user.makesWorkspaces ? 'A team works in a team workspace: make one from the Spaces panel, and invite people from its settings. ' : ''}<button type="button" class="btn sm" data-skip-welcome>Skip to an empty Desk</button></p>
</div>`;
  const { spaces, shared, starred } = frameWorkspaces(f.workspaces, f.documents, f.user.id);
  return appPage({ title: 'Welcome', nonce: f.nonce, ...(f.csrf ? { csrf: f.csrf } : {}), user: f.user, workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'home' }, agents: f.agents, crumbs: [{ label: 'Welcome' }], body }, WELCOME_SCRIPT);
}

/** Whether a space holds nothing yet: no documents, no kind of work, no registry. */
export function spaceEmpty(documents: number, kinds: number, registries: number): boolean {
  return documents === 0 && kinds === 0 && registries === 0;
}

/** Makes a registry from the inline form, then reloads the space. */
const EMPTY_SCRIPT = `document.addEventListener('submit',function(e){var f=e.target.closest('form[data-make-registry]');if(!f)return;e.preventDefault();var say=f.querySelector('[role=alert]');say.hidden=true;
vtSend('POST',f.getAttribute('data-url'),{prefix:f.querySelector('input[name=prefix]').value.trim().toUpperCase(),name:f.querySelector('input[name=name]').value.trim()}).then(function(){location.reload()}).catch(function(x){say.textContent=x.message||'That did not work.';say.hidden=false})});`;

export function emptySpaceHtml(f: Frame & { readonly workspace: AccessibleWorkspace; readonly members?: readonly Member[]; readonly scope?: WorkspaceScope; readonly program?: WorkspaceScope }): string {
  const ws = f.workspace;
  const where = f.program ?? f.scope;
  const slug = encodeURIComponent(ws.slug);
  const author = ws.role === 'author';
  const form = (icon: string, title: string, text: string, go: string): string => `<div class="st-form"><span class="st-ic">${icon}</span><div><b>${title}</b><p>${text}</p></div><div class="go">${go}</div></div>`;
  const registry = author
    ? `<form class="st-ctl" data-make-registry data-url="/api/v1/workspaces/${slug}/registries"><label class="sr-only" for="reg-prefix">Prefix</label><input class="field" id="reg-prefix" name="prefix" maxlength="12" placeholder="Prefix, like SHOP" required pattern="[A-Za-z][A-Za-z0-9]{1,11}" style="width:140px"><label class="sr-only" for="reg-name">Name</label><input class="field" id="reg-name" name="name" maxlength="120" placeholder="Name" required style="width:180px"><button class="btn" type="submit">Make a registry</button><p class="st-note bad" role="alert" hidden></p></form>`
    : '';
  const forms = [
    form('<span class="seal" aria-hidden="true"></span>', 'Records', 'Decisions about how this space is built. Readers find the rule here; agents cite their keys. Records live in a registry with a prefix of its own.', registry),
    form(ico('book', 14), 'Docs', 'Diagrams, pages, and decks. An agent can read a repository and draw the first map, with evidence on every box.', author ? `<a class="btn primary" href="/new?in=${slug}">New diagram</a><a class="btn" href="/import/${slug}">Import</a>` : ''),
    form(ico('board', 14), 'Work', 'A kind of work gives the space a board of its own, with a flow of states that proof moves.', author ? `<a class="btn" href="/w/${slug}/flow/new">Add a kind</a>` : ''),
    form(ico('link', 14), 'Connectors', 'Connect a repository or a catalog, and commits and deployments become proof, so states move on their own.', `<a class="btn" href="${spaceSettingsHref(ws.slug)}#sp-connectors">Connectors</a>`),
  ].join('');
  const people = (f.members ?? []).map((x) => `<div class="st-tr"><div class="st-td">${x.kind === 'user' ? personLine(x.name, 'md') : `<span class="who-line">${ico(x.kind === 'team' ? 'users' : 'org', 14)}<span>${escapeHtml(x.name)}</span></span>`}</div><div class="st-td end"><span class="pill">${x.role === 'author' ? 'Can edit' : 'Can view'}</span></div></div>`).join('');
  const who = people ? `<h2 class="st-hsec">Who is here</h2><div class="st-tbl" style="--cols:minmax(0,1fr) auto;margin:0">${people}</div>` : '';
  const body = `${pageHeader({ tile: { form: 'space', name: ws.name, slug: ws.slug }, title: ws.name, large: true, sub: [accessPills(ws), `${where ? `A space in ${escapeHtml(where.name)}. ` : ''}It holds nothing yet.`], actions: `<a class="btn" href="${spaceSettingsHref(ws.slug)}">${ico('gear', 14)}Space settings</a>` })}
${scopesHtml(f.scope, f.program)}<h2 class="st-hsec">What this space can hold, and the next move for each</h2><div class="st-forms">${forms}</div>${who}`;
  const { spaces, shared, starred } = frameWorkspaces(f.workspaces, f.documents, f.user.id);
  return appPage({ title: ws.name, nonce: f.nonce, ...(f.csrf ? { csrf: f.csrf } : {}), user: f.user, workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'workspace', slug: ws.slug }, node: 'room', agents: f.agents, body: `<div class="st-wel">${body}</div>` }, EMPTY_SCRIPT);
}
