/**
 * The sections of a space's settings (space-settings.ts): its members and
 * invites, its kinds of work, its connectors, its publications, its
 * journal, and its activity. Each one draws what the workspace holds and
 * every write goes through the same API routes and checks as any client.
 */
import { deploymentsLine } from './admin-work.ts';
import { DELETE_RULES, deleteRule, type AccessibleWorkspace, type DeleteRule } from '../authz.ts';
import type { Activity, Member, PendingInvite, WorkspacePublication, WorkspaceSource } from './workspace-data.ts';
import { blockedReason } from '../publishing/repo.ts';
import { connectorBlocked } from '../sources/repo.ts';
import { BACKGROUND_WRITERS, backgroundWritersOn } from '../journal/writers.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { keyChip, menuButton, personFace, segmented, systemFace } from './grammar.ts';
import { plural, when } from './library.ts';
import { who } from './people.ts';

/** A kind of work the space defines (VAN-3068): its prefix and name, its lifecycle in the flow editor, and the file that keeps it. */
export interface KindSetup {
  readonly prefix: string;
  readonly name: string;
  /** The kind's lifecycle in the flow editor. */
  readonly flow: string;
  /** The document that keeps its definition, when it has one. */
  readonly document?: string;
  readonly items: number;
}

const api = (ws: AccessibleWorkspace): string => `/api/v1/workspaces/${encodeURIComponent(ws.slug)}`;

/** A section of the page: its anchor, its heading and count, an act at the right, and a line under it. */
export function sec(id: string, title: string, body: string, o: { readonly n?: string; readonly act?: string; readonly line?: string; readonly cls?: string } = {}): string {
  return `<section class="st-sec st-anchor${o.cls ? ` ${o.cls}` : ''}" id="${id}" aria-labelledby="h-${id}"><div class="st-h"><h2 id="h-${id}">${title}</h2>${o.n ? `<span class="n">${o.n}</span>` : ''}${o.act ? `<span class="sp"></span>${o.act}` : ''}${o.line ? `<p>${o.line}</p>` : ''}</div>${body}</section>`;
}

export function row(label: string, small: string, control: string): string {
  return `<div class="st-row"><div class="st-lab"><b>${label}</b>${small ? `<small>${small}</small>` : ''}</div><div class="st-ctl">${control}</div></div>`;
}

/** A segmented control that saves one workspace setting. */
function setting(name: string, label: string, options: readonly (readonly [string, string])[], current: string): string {
  return `<span class="st-pick" data-ws-setting="${escapeHtml(name)}">${segmented(label, options.map(([value, text]) => ({ label: text, value, pressed: value === current })))}</span>`;
}

const DELETE_RULE_TEXT: Record<DeleteRule, string> = { makers: 'The person who made it', authors: 'Anyone who can edit', owner: 'Only the owner' };

export function membersSection(ws: AccessibleWorkspace, members: readonly Member[], invites: readonly PendingInvite[], owner: boolean, me: string): string {
  const role = menuButton({ label: 'Can edit', ariaLabel: 'Role for the invite', name: 'role', items: [{ label: 'Can view', value: 'viewer', checked: false }, { label: 'Can edit', value: 'author', checked: true }] });
  const invite = ws.kind === 'team'
    ? `<form class="st-make" data-ws-form="POST" data-url="${api(ws)}/invites"><label class="sr-only" for="inv-email">Email</label><input class="field" id="inv-email" name="email" type="email" placeholder="Invite by email address" autocomplete="off" required>${role}<button class="btn primary" type="submit">Invite</button><p class="st-note">Someone who signed in here before gets access at once. Anyone else gets it the first time they sign in with that address.</p></form>`
    : '<p class="st-note st-pad">This is a personal space. Make a team workspace to work with other people.</p>';
  const rows = members.map((x) => {
    const face = x.kind === 'user' ? personFace(x.name, 'lg') : `<span class="st-ic" aria-hidden="true">${ico(x.kind === 'team' ? 'users' : 'org', 14)}</span>`;
    const kind = x.kind === 'team' ? 'Team' : x.kind === 'org' ? 'Everyone in the organization' : x.detail;
    // A grant the tree keeps comes back on its next sync, so only a hand-set one is removed here.
    const tree = x.origin?.from === 'tree' ? x.origin.via : undefined;
    const how = tree !== undefined ? `From the scope tree: ${escapeHtml(tree)}` : x.grant ? 'Named here' : 'Owns it';
    const remove = x.grant && tree === undefined && !(x.kind === 'user' && x.subject === me) ? `<button class="btn sm" type="button" data-ws-act="DELETE" data-url="${api(ws)}/grants/${encodeURIComponent(x.grant)}" data-confirm="Remove ${escapeHtml(x.name)} from ${escapeHtml(ws.name)}?">Remove</button>` : '';
    return `<div class="st-tr"><div class="st-td">${face}<span class="st-who"><b>${escapeHtml(x.name)}</b><small>${escapeHtml(kind)}</small></span></div><div class="st-td" data-l="In by">${how}</div><div class="st-td" data-l="Role"><span class="pill${x.role === 'author' ? ' info' : ''}">${x.role === 'author' ? 'Can edit' : 'Can view'}</span></div><div class="st-td end">${remove}</div></div>`;
  });
  const waiting = invites.map((i) => `<div class="st-tr"><div class="st-td">${personFace(i.email, 'lg')}<span class="st-who"><b>${escapeHtml(i.email)}</b><small>Invited, not signed in yet</small></span></div><div class="st-td" data-l="In by">An invite</div><div class="st-td" data-l="Role"><span class="pill">${i.role === 'author' ? 'Can edit' : 'Can view'}</span></div><div class="st-td end"><button class="btn sm" type="button" data-ws-act="DELETE" data-url="${api(ws)}/invites/${encodeURIComponent(i.id)}">Withdraw</button></div></div>`);
  const table = `<div class="st-tbl"><div class="st-tr h"><span>Member</span><span>How they are in</span><span>Role</span><span></span></div>${[...rows, ...waiting].join('')}</div>`;
  const rule = deleteRule(ws);
  const del = ws.kind === 'team'
    ? row('Who may delete diagrams', `The owner and org admins always can. A delete cannot be undone.${owner ? '' : ' Only the owner and org admins change this.'}`, owner ? `<span class="st-pick" data-ws-setting="deleteDiagrams">${menuButton({ label: DELETE_RULE_TEXT[rule], ariaLabel: 'Who may delete diagrams', items: DELETE_RULES.map((r) => ({ label: DELETE_RULE_TEXT[r], value: r, checked: r === rule })) })}</span>` : `<span class="pill">${DELETE_RULE_TEXT[rule]}</span>`)
    : '';
  return sec('sp-members', 'Members', `${invite}${table}${del}`, { n: plural(members.length, 'member') });
}

export function kindsSection(ws: AccessibleWorkspace, kinds: readonly KindSetup[]): string {
  const add = ws.role === 'author' ? `<a class="btn sm" href="/w/${encodeURIComponent(ws.slug)}/flow/new">${ico('plus', 14)}Add a kind</a>` : '';
  const cards = kinds.map((k) => `<div class="st-card"><div class="hd"><span class="ring" aria-hidden="true"></span><div><b>${keyChip(k.prefix, `/w/${encodeURIComponent(ws.slug)}?tab=work&kind=${encodeURIComponent(k.prefix)}`)} ${escapeHtml(k.name)}</b><small>${plural(k.items, 'item')}</small></div></div><div class="ft"><span class="sp"></span>${k.document ? `<a class="btn sm" href="${escapeHtml(k.document)}">Its definition</a>` : ''}<a class="btn sm" href="${escapeHtml(k.flow)}">Open the flow editor</a></div></div>`);
  const body = cards.length ? `<div class="st-cards">${cards.join('')}</div>` : '<p class="st-note st-pad">No kind of work here yet. A kind has its own flow of states, moved by proof.</p>';
  return sec('sp-kinds', 'Kinds of work', body, { act: add, line: 'Each kind has its own flow of states, and the flow says what proof moves them. Its board is drawn from the items, never by hand.' });
}

function stat(n: number, label: string): string {
  return `<span><b class="st-num">${n}</b> ${label}</span>`;
}

export function connectorsSection(ws: AccessibleWorkspace, list: readonly WorkspaceSource[], approval: boolean, now: number): string {
  const cards = list.map(({ source: s, bound, pending, next, runRefused, deployments }) => {
    const last = s.last_run;
    const blocked = connectorBlocked(s, approval);
    const pill = s.approval === 'stopped' ? '<span class="pill bad">Stopped by an admin</span>' : blocked && s.enabled ? '<span class="pill warn">Waiting for an admin</span>' : !s.enabled ? '<span class="pill">Paused</span>' : pending === 'running' ? '<span class="pill info">Running</span>' : pending === 'queued' ? '<span class="pill info">Queued</span>' : !last ? '<span class="pill">Never run</span>' : last.status === 'failed' ? '<span class="pill bad">Failed</span>' : '<span class="pill ok">Healthy</span>';
    const runs = s.every_minutes === null ? 'Runs on a runner of its own' : `Runs every ${plural(s.every_minutes, 'minute')}${next ? `, next in ${plural(Math.max(1, Math.round((next.getTime() - now) / 60_000)), 'minute')}` : ''}`;
    const run = ws.role === 'author' && !runRefused ? `<button class="btn sm" type="button" data-run="${api(ws)}/connectors/${encodeURIComponent(s.id)}/run">Run now</button>` : '';
    return `<div class="st-card"><div class="hd">${systemFace(s.connector, 'lg')}<div><b>${escapeHtml(s.name)}</b><small>${escapeHtml(s.connector)} / ${escapeHtml(s.slug)}. Signs in as the app <span class="st-mono">${escapeHtml(s.client_id)}</span>.</small></div></div>
<div class="ft">${stat(last?.counts.entities ?? 0, 'boxes')}${stat(last?.counts.relations ?? 0, 'arrows')}${stat(bound, bound === 1 ? 'diagram' : 'diagrams')}</div>${deployments ? `<div class="ft">${deploymentsLine(deployments, now)}</div>` : ''}${last?.status === 'failed' && last.error ? `<div class="banner bad">${ico('error')}<span>${escapeHtml(last.error)}</span></div>` : ''}
<div class="ft">${pill}<span>${last ? `Last run ${escapeHtml(when(new Date(last.at), now).toLowerCase())}` : 'Never run'}</span><span>${runs}</span><span class="sp"></span>${run}</div></div>`;
  });
  const body = cards.length ? `<div class="st-cards">${cards.join('')}</div>` : '<p class="st-note st-pad">No connectors here yet. An author adds one through the API or by asking an agent: Azure, Kubernetes, Orrery, Cloudflare, git, any HTTP API, or a push endpoint.</p>';
  return sec('sp-connectors', 'Connectors', body, { n: list.length ? String(list.length) : '', line: `What this space reads from outside the hub, so its diagrams stay true. Only this space sees what a connector sends.${approval ? ' On this hub a new connector sends once an admin approves it.' : ''}` });
}

function triggerText(t: WorkspacePublication['publication']['trigger']): string {
  if (t.kind === 'on-save') return 'On every new version';
  if (t.kind === 'schedule') return `On a schedule: ${t.cron}`;
  return 'When asked';
}

export function publicationsSection(ws: AccessibleWorkspace, list: readonly WorkspacePublication[], approval: boolean, now: number): string {
  const rows = list.map(({ publication: p, documentName }) => {
    const last = p.last_run;
    const blocked = blockedReason(p, approval);
    const pill = p.approval === 'stopped' ? '<span class="pill bad">Stopped by an admin</span>' : blocked ? '<span class="pill warn">Waiting for an admin</span>' : !p.enabled ? '<span class="pill">Paused</span>' : !last ? '<span class="pill">Not run yet</span>' : last.status === 'failed' ? `<span class="pill bad" title="${escapeHtml(last.error ?? '')}">Failed ${escapeHtml(when(new Date(last.at), now).toLowerCase())}</span>` : `<span class="pill ok">${escapeHtml(when(new Date(last.at), now))}</span>`;
    const run = ws.role === 'author' && !blocked ? `<button class="btn sm" type="button" data-run="${api(ws)}/publications/${encodeURIComponent(p.id)}/run">${last?.status === 'failed' ? 'Retry' : 'Run'}</button>` : '';
    return `<div class="st-tr"><div class="st-td">${systemFace(p.target)}<span class="st-who"><b>${escapeHtml(p.name)}</b><small>${escapeHtml(documentName)} as ${escapeHtml(p.formats.join(', ').toUpperCase())}</small></span></div><div class="st-td" data-l="To">${escapeHtml(p.target)}, ${escapeHtml(triggerText(p.trigger).toLowerCase())}</div><div class="st-td" data-l="Last">${pill}</div><div class="st-td end">${run}</div></div>`;
  });
  const body = rows.length ? `<div class="st-tbl"><div class="st-tr h"><span>What</span><span>Where</span><span>Last</span><span></span></div>${rows.join('')}</div>` : '<p class="st-note st-pad">Nothing is published from here yet. An author sets one up through the API or by asking an agent.</p>';
  return sec('sp-pubs', 'Publications', body, { n: list.length ? String(list.length) : '', line: `Where this space's diagrams, pages, and decks are read outside the hub, fresh on every change.${approval ? ' On this hub a new publication runs once an admin approves it.' : ''}` });
}

/** A team space's journal (VAN-3083), or a personal space's background writers (VAN-2018); off by default, the owner's to turn on. */
export function journalSection(ws: AccessibleWorkspace, owner: boolean): string {
  const team = ws.kind === 'team';
  const on = team ? ws.settings['journal'] === 'on' : backgroundWritersOn(ws);
  const name = team ? 'journal' : BACKGROUND_WRITERS;
  const words = team ? 'A journal of one page a day, written by the workspace agent.' : 'Your own sessions write your journal. Turn this on to let background runs, a standing delegation or a routine, write it too; each version they write names the run.';
  const control = owner ? setting(name, team ? 'Journal' : 'Background writers', [['off', 'Off'], ['on', 'On']], on ? 'on' : 'off') : `<span class="pill">${on ? 'On' : 'Off'}</span>`;
  return sec('sp-journal', 'Journal', row(team ? 'Keep a journal' : 'Background writers', `${words}${owner ? '' : ' Only the owner and org admins change this.'}`, control));
}

const SAID: Record<string, string> = {
  'document.save': 'saved a new version of',
  'document.delete': 'deleted',
  'comment.create': 'commented on',
  'comment.update': 'edited a comment on',
  'comment.resolve': 'resolved a comment on',
  'comment.reopen': 'reopened a comment on',
  'comment.delete': 'deleted a comment on',
  'publication.create': 'set up',
  'publication.update': 'changed',
  'publication.delete': 'removed a publication',
  'publication.run': 'published',
  'publication.run.queue': 'asked to publish',
  'publication.approve': 'approved',
  'publication.stop': 'stopped',
  'workspace.create': 'created the workspace',
  'workspace.update': 'changed the workspace settings',
  'workspace.export': 'exported the workspace',
  'workspace.import': 'imported into the workspace',
  'workspace.review': 'reviewed the workspace',
  'decision.create': 'wrote the decision',
  'decision.update': 'refined the decision',
  'decision.supersede': 'superseded the decision',
  'decision.import': 'imported the decision',
  'registry.create': 'made the decision registry',
  'registry.update': 'changed the decision registry',
  'registry.import': 'imported decision records into',
  'grant.set': 'changed who has access',
  'grant.remove': "removed someone's access",
};

export function activitySection(list: readonly Activity[], now: number): string {
  const rows = list.map((a) => {
    const verb = SAID[a.what] ?? a.what.replace(/\./g, ' ');
    return `<div class="st-tr"><div class="st-td"><span><b>${who(a.who)}</b> ${escapeHtml(verb)}${a.subject ? ` <b>${escapeHtml(a.subject)}</b>` : ''}</span></div><div class="st-td end"><time datetime="${a.at.toISOString()}">${escapeHtml(when(a.at, now))}</time></div></div>`;
  });
  const body = rows.length ? `<div class="st-tbl" style="--cols:minmax(0,1fr) auto">${rows.join('')}</div>` : '<p class="st-note st-pad">Nothing has happened here yet.</p>';
  return sec('sp-activity', 'Activity', body, { line: 'Saves, comments, publications, and access changes, newest first.' });
}
