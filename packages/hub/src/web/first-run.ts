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
import { spaceName } from './library.ts';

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

/** Whether a reader meets the Welcome: they never skipped it, may open no team space, have saved nothing (the task list the hub gives their space is not theirs), and nothing is on their Desk. */
export function firstRun(workspaces: readonly AccessibleWorkspace[], documents: readonly HomeDocument[], desk: DeskHolds, seen: boolean): boolean {
  const m = desk.mine;
  const lists = [m.owned, m.running, m.stopped, m.waiting, m.waiting.records, m.waiting.conflicts, m.watched, m.due];
  // A hub that reads another system's approvals shows them on every Desk, so that Desk is never empty.
  const elsewhere = m.elsewhere !== undefined;
  return !seen && workspaces.every((w) => w.kind !== 'team') && documents.every((d) => d.form === 'kind') && lists.every((l) => l.total === 0) && !m.waiting.stale.length && !desk.told.length && !desk.mentions.length && !elsewhere;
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
<div class="st-hero">${markSvg(64, 'wel')}<div><h1>Welcome to Vantage</h1><p>Where your team records decisions, plans work, and draws its systems.</p></div></div>
<div class="st-moves">
${move(`<span class="st-ic">${ico('floor', 14)}</span>`, 'Connect an agent', 'Your coding agent works here for you. It drafts diagrams and decisions from your code. You approve them.', '<a class="btn primary" href="/settings/tokens#connect">Connect</a>', 'One command', true)}
${move(`<span class="st-ic">${ico('import', 14)}</span>`, 'Bring your work in', 'Import drawings from draw.io, Visio, Lucidchart, or Mermaid. You see what came in before it is saved. Your agent can bring in Jira or YouTrack work too.', own ? `<a class="btn" href="/import/${encodeURIComponent(own.slug)}">Import a drawing</a>` : '', 'You check it first')}
${move(`<span class="st-ic">${ico('layers', 14)}</span>`, 'Start a project', 'Name it and pick how it starts: a task list, or a plan with outcomes and the tasks under them. Vantage sets up the rest.', '<button type="button" class="btn" data-create data-create-as="project">New project</button>', '')}
${move(`<span class="st-ic">${ico('diagram', 14)}</span>`, 'Start a diagram', 'Describe it to your agent, or write it yourself. Vantage lays it out for you.', `<a class="btn" href="/new${into}">New diagram</a>`, '<span class="st-hint">Or press <kbd>C</kbd></span>')}
</div>
<p class="st-note">${f.user.makesWorkspaces ? 'To work with a team, make a team space from the Spaces panel. Then invite people from its settings. ' : ''}<button type="button" class="btn sm" data-skip-welcome>Skip to an empty Desk</button></p>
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
    ? `<form class="st-ctl" data-make-registry data-url="/api/v1/workspaces/${slug}/registries"><label class="sr-only" for="reg-prefix">Prefix</label><input class="field" id="reg-prefix" name="prefix" maxlength="12" placeholder="Prefix, like SHOP" required pattern="[A-Za-z][A-Za-z0-9]{1,11}" style="width:140px"><label class="sr-only" for="reg-name">Name</label><input class="field" id="reg-name" name="name" maxlength="120" placeholder="Name" required style="width:180px"><button class="btn" type="submit">Make a decision list</button><p class="st-note bad" role="alert" hidden></p></form>`
    : '';
  // The restricted area is a part of its person's space (VAN-2025): it holds their docs and journal, with none of a team space's setup.
  const area = ws.kind === 'area';
  const docsForm = form(ico('book', 14), 'Docs', area ? 'Diagrams, pages, and decks only you and your own agents see.' : 'Diagrams, pages, and decks. Your agent can draw the first map from your code.', author ? `<a class="btn primary" href="/new?in=${slug}">New diagram</a><a class="btn" href="/import/${slug}">Import</a>` : '');
  const forms = area ? docsForm : [
    form('<span class="seal" aria-hidden="true"></span>', 'Records', 'Decisions about how this space is built. Each one gets an ID, like SHOP-1.', registry),
    docsForm,
    form(ico('board', 14), 'Work', 'A project gives the space a task list, or a plan with outcomes and the tasks under them. A work type gives it a board with its own steps.', author ? `<button type="button" class="btn primary" data-create data-create-as="project" data-create-space="${escapeHtml(ws.slug)}">New project</button><a class="btn" href="/w/${slug}/flow/new">Add a work type</a>` : ''),
    form(ico('link', 14), 'Connectors', 'Connect your code or a catalog. Work then moves on its own when it ships.', `<a class="btn" href="${spaceSettingsHref(ws.slug)}#sp-connectors">Connectors</a>`),
  ].join('');
  const people = (area ? [] : (f.members ?? [])).map((x) => `<div class="st-tr"><div class="st-td">${x.kind === 'user' ? personLine(x.name, 'md') : `<span class="who-line">${ico(x.kind === 'team' ? 'users' : 'org', 14)}<span>${escapeHtml(x.name)}</span></span>`}</div><div class="st-td end"><span class="pill">${x.role === 'author' ? 'Can edit' : 'Can view'}</span></div></div>`).join('');
  const who = people ? `<h2 class="st-hsec">Who is here</h2><div class="st-tbl" style="--cols:minmax(0,1fr) auto;margin:0">${people}</div>` : '';
  const name = spaceName(ws, f.user.id);
  const home = area ? f.workspaces.find((w) => w.id === ws.area_of) : undefined;
  const lede = area ? 'Only you and your own agents see what is here, and nothing in it leaves you. It holds nothing yet.' : `${where ? `A space in ${escapeHtml(where.name)}. ` : ''}It holds nothing yet.`;
  const body = `${pageHeader({ tile: { form: 'space', name, slug: ws.slug }, title: name, large: true, sub: [accessPills(ws), lede], actions: `<a class="btn" href="${spaceSettingsHref(ws.slug)}">${ico('gear', 14)}Space settings</a>` })}
${scopesHtml(f.scope, f.program)}<h2 class="st-hsec">What you can do here</h2><div class="st-forms">${forms}</div>${who}`;
  const { spaces, shared, starred } = frameWorkspaces(f.workspaces, f.documents, f.user.id);
  const crumbs = home ? { crumbs: [{ label: spaceName(home, f.user.id), href: `/w/${encodeURIComponent(home.slug)}` }, { label: name }] } : {};
  return appPage({ title: name, ...crumbs, nonce: f.nonce, ...(f.csrf ? { csrf: f.csrf } : {}), user: f.user, workspaces: spaces, sharedCount: shared, starredCount: starred, place: { kind: 'workspace', slug: ws.slug }, node: 'room', agents: f.agents, body: `<div class="st-wel">${body}</div>` }, EMPTY_SCRIPT);
}
