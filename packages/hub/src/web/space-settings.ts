/**
 * A space's settings at /settings/spaces/:slug, under the one Settings nav
 * (VAN-5017): its name and where it sits, its members (authors only, as in
 * the API), its kinds of work, its connectors and publications, its
 * journal, who rules its records (VAN-2017), its source and access, and
 * its activity. Its owner reaches it from Spaces you own; anyone who may
 * open the space may read it, and the old workspace tabs send here.
 */
import { isWorkspaceOwner, type AccessibleWorkspace } from '../authz.ts';
import { LEVEL_MEANS, levelOf } from '../scopes/level.ts';
import type { WorkspaceScope } from '../scopes/outline.ts';
import type { MirrorView } from '../workspace-mirror.ts';
import type { AuthorityView } from '../governance/workspace-authority.ts';
import type { Activity, Member, PendingInvite, WorkspacePublication, WorkspaceSource } from './workspace-data.ts';
import { lockLine, MIRROR_SCRIPT, sourceSettings } from './mirror-view.ts';
import { authoritySection, POLICY_SCRIPT } from './authority.ts';
import { escapeHtml } from './html.ts';
import { pageHeader } from './grammar.ts';
import { spaceName } from './library.ts';
import { settingsPage, type SettingsFrame } from './settings-nav.ts';
import { activitySection, connectorsSection, journalSection, kindsSection, membersSection, publicationsSection, row, sec, type KindSetup } from './space-settings-parts.ts';

export interface SpaceSettingsModel extends SettingsFrame {
  readonly workspace: AccessibleWorkspace;
  /** Its members and invites, for an author; undefined for a reader. */
  readonly members?: readonly Member[];
  readonly invites?: readonly PendingInvite[];
  readonly sources: readonly WorkspaceSource[];
  readonly publications: readonly WorkspacePublication[];
  /** PUBLICATION_APPROVAL and CONNECTOR_APPROVAL: new ones wait for an admin. */
  readonly approvalRequired: boolean;
  readonly connectorApproval: boolean;
  readonly activity: readonly Activity[];
  readonly setup: readonly KindSetup[];
  /** Who rules its records and who reads it; team workspaces only. */
  readonly authority?: AuthorityView;
  readonly source: MirrorView;
  readonly scope?: WorkspaceScope;
  readonly program?: WorkspaceScope;
}

function where(s: WorkspaceScope): string {
  return `${escapeHtml(s.name)}, a ${escapeHtml(s.kind)}${s.above.length ? ` in ${s.above.map((a) => escapeHtml(a.name)).join(', in ')}` : ''}`;
}

function general(m: SpaceSettingsModel, name: string): string {
  const ws = m.workspace;
  const api = `/api/v1/workspaces/${encodeURIComponent(ws.slug)}`;
  const rename = ws.role === 'author' && ws.kind === 'team'
    ? `<form class="st-ctl" data-ws-form="PATCH" data-url="${api}"><label class="sr-only" for="sp-name">Space name</label><input class="field" id="sp-name" name="name" maxlength="200" value="${escapeHtml(ws.name)}" required><button class="btn" type="submit">Rename</button></form>`
    : `<b>${escapeHtml(name)}</b>`;
  const level = levelOf(ws.level);
  const rows = [
    `<div class="st-row"><div class="st-lab"><b>Name</b></div>${rename.startsWith('<form') ? rename : `<div class="st-ctl">${rename}</div>`}</div>`,
    row('Belongs to', m.scope ? `${where(m.scope)}. People who can read the scope can read the space.` : 'The whole estate. The scope tree places it.', ''),
    ...(m.program ? [row('Serves', `${where(m.program)}.`, '')] : []),
    row('Level', `Holds ${escapeHtml(LEVEL_MEANS[level])}${ws.work_kind ? `. Its work is filed in ${escapeHtml(ws.work_kind)}` : ''}.`, `<span class="pill${level === 'restricted' ? ' warn' : ''}">${escapeHtml(level.charAt(0).toUpperCase() + level.slice(1))}</span>`),
  ];
  return sec('sp-general', 'General', rows.join(''));
}

/**
 * Sends a space form (its fields; a menu button named in it gives its pick),
 * a button's call, or a picked setting, with the session, then reloads or
 * says what happened; runs a connector or a publication now.
 */
const SCRIPT = `(function(){var slug=document.querySelector('[data-space-slug]');if(!slug)return;var api='/api/v1/workspaces/'+encodeURIComponent(slug.getAttribute('data-space-slug'));
function fail(x){vtSay(x.message||'That did not work.')}
document.addEventListener('submit',function(e){var f=e.target.closest('form[data-ws-form]');if(!f)return;e.preventDefault();var o={};Array.prototype.forEach.call(f.elements,function(el){if(el.name)o[el.name]=el.value});f.querySelectorAll('.select[data-name]').forEach(function(s){var c=s.querySelector('[aria-checked=true]');if(c)o[s.getAttribute('data-name')]=c.getAttribute('data-value')});
vtSend(f.getAttribute('data-ws-form'),f.getAttribute('data-url'),o).then(function(){location.reload()}).catch(fail)});
document.addEventListener('click',function(e){var b=e.target.closest('[data-ws-act]');if(b&&!b.disabled){var c=b.getAttribute('data-confirm');if(c&&!confirm(c))return;b.disabled=true;vtSend(b.getAttribute('data-ws-act'),b.getAttribute('data-url')).then(function(){location.reload()}).catch(function(x){b.disabled=false;fail(x)});return}
var r=e.target.closest('[data-run]');if(r&&!r.disabled){r.disabled=true;vtSend('POST',r.getAttribute('data-run')).then(function(){vtSay('Queued. It runs in the background; reload to see the result.')}).catch(function(x){r.disabled=false;fail(x)})}});
document.addEventListener('vt-pick',function(e){var p=e.target.closest('[data-ws-setting]');if(!p)return;var s={};s[p.getAttribute('data-ws-setting')]=e.detail.value;vtSend('PATCH',api,{settings:s}).then(function(){vtSay('Saved.')}).catch(fail)})})();`;

const SECTIONS: readonly (readonly [string, string])[] = [
  ['General', 'sp-general'],
  ['Members', 'sp-members'],
  ['Kinds of work', 'sp-kinds'],
  ['Connectors', 'sp-connectors'],
  ['Publications', 'sp-pubs'],
  ['Journal', 'sp-journal'],
  ['Authority', 'sp-authority'],
  ['Source and access', 'sp-access'],
  ['Activity', 'sp-activity'],
];

export function spaceSettingsHtml(m: SpaceSettingsModel): string {
  const now = m.now ?? Date.now();
  const ws = m.workspace;
  const name = spaceName(ws, m.user.id);
  const owner = isWorkspaceOwner({ userId: m.user.id, admin: m.user.admin ?? false }, ws);
  const members = m.members ? membersSection(ws, m.members, m.invites ?? [], owner, m.user.id) : '';
  const authority = m.authority ? `<section class="st-sec st-anchor" id="sp-authority"><div class="st-pad st-wrapped">${authoritySection(m.authority)}</div></section>` : '';
  const access = `<section class="st-sec st-anchor" id="sp-access"><div class="st-pad st-wrapped">${sourceSettings(ws, m.source, { id: m.user.id, admin: m.user.admin ?? false })}</div></section>`;
  const sections = SECTIONS.filter(([, id]) => (id !== 'sp-members' || members) && (id !== 'sp-authority' || authority) && (id !== 'sp-journal' || ws.kind === 'team' || owner));
  const body = `<div data-space-slug="${escapeHtml(ws.slug)}" hidden></div>${pageHeader({ tile: { form: 'space', name: ws.name, slug: ws.slug }, title: name, sub: [owner ? 'Members, work, connectors, publications, and who rules its records.' : 'How this space is set. Its owner and authors change it.'] })}${lockLine(ws, m.source)}
${general(m, name)}${members}${kindsSection(ws, m.setup)}${connectorsSection(ws, m.sources, m.connectorApproval, now)}${publicationsSection(ws, m.publications, m.approvalRequired, now)}${ws.kind === 'team' || owner ? journalSection(ws, owner) : ''}${authority}${access}${activitySection(m.activity, now)}`;
  return settingsPage(m, {
    title: `${name} settings`,
    on: { space: ws.slug },
    space: { slug: ws.slug, name },
    crumbs: [{ label: 'Spaces you own', href: '/settings#spaces' }, { label: name }],
    actions: [{ label: 'Open the space', icon: 'enter', href: `/w/${encodeURIComponent(ws.slug)}` }],
    sections,
    body,
    script: SCRIPT + MIRROR_SCRIPT + (m.authority ? POLICY_SCRIPT : ''),
  });
}
