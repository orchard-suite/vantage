/**
 * A space's settings at /settings/spaces/:slug, under the one Settings nav
 * (VAN-5017): its name and where it sits, its members (authors only, as in
 * the API), its kinds of work, its connectors and publications, its
 * journal, who rules its records (VAN-2017), its source and access, and
 * its activity. Its owner reaches it from Spaces you own; anyone who may
 * open the space may read it, and the old workspace tabs send here.
 */
import { isWorkspaceOwner, type AccessibleWorkspace } from '../authz.ts';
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
import { activitySection, connectorsSection, journalSection, kindsSection, membersSection, publicationsSection, type KindSetup } from './space-settings-parts.ts';
import { generalSection, notificationsSection, type ScopeChoice } from './space-settings-general.ts';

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
  /** Its owner, by name and email, when it has one. */
  readonly ownerPerson?: { readonly name: string; readonly email: string | null };
  /** Every scope in the tree, for the owner's pickers; empty for anyone else. */
  readonly scopes: readonly ScopeChoice[];
  /** Whether the hub allows guest links at all (GUEST_LINKS). */
  readonly guestLinks: boolean;
}

/**
 * Sends a space form (its fields; a menu button named in it gives its pick),
 * a button's call, or a picked setting, with the session, then reloads or
 * says what happened; runs a connector or a publication now.
 */
const SCRIPT = `(function(){var slug=document.querySelector('[data-space-slug]');if(!slug)return;var api='/api/v1/workspaces/'+encodeURIComponent(slug.getAttribute('data-space-slug'));
function fail(x){vtSay(x.message||'That did not work.')}
function put(o,name,v){var ks=name.split('.'),x=o;for(var i=0;i<ks.length-1;i++){x=x[ks[i]]=x[ks[i]]||{}}x[ks[ks.length-1]]=v}
function targets(v){return v.split(/[\\s,]+/).filter(Boolean).map(function(t){var m=/^(group|chain):(.+)$/.exec(t);if(m){var r={};r[m[1]]=m[2];return r}return {person:t}})}
function val(el){if(el.type==='number')return el.value===''?null:Number(el.value);if(el.hasAttribute('data-targets'))return targets(el.value);if(el.hasAttribute('data-null')&&el.value==='')return null;return el.value}
function pick(v){return v==='true'?true:v==='false'?false:v}
document.addEventListener('submit',function(e){var f=e.target.closest('form[data-ws-form]');if(!f)return;e.preventDefault();var c=f.getAttribute('data-confirm');if(c&&!confirm(c))return;var o={};Array.prototype.forEach.call(f.elements,function(el){if(!el.name)return;if(el.type==='checkbox'){if(el.hasAttribute('data-list')){var at=el.name.split('.').reduce(function(x,k){return x&&x[k]},o);if(!Array.isArray(at)){at=[];put(o,el.name,at)}if(el.checked)at.push(el.value)}else put(o,el.name,el.checked);return}put(o,el.name,val(el))});f.querySelectorAll('.select[data-name]').forEach(function(s){var c=s.querySelector('[aria-checked=true]');if(c)o[s.getAttribute('data-name')]=c.getAttribute('data-value')});
vtSend(f.getAttribute('data-ws-form'),f.getAttribute('data-url'),o).then(function(){location.reload()}).catch(fail)});
document.addEventListener('click',function(e){var b=e.target.closest('[data-ws-act]');if(b&&!b.disabled){var c=b.getAttribute('data-confirm');if(c&&!confirm(c))return;b.disabled=true;vtSend(b.getAttribute('data-ws-act'),b.getAttribute('data-url')).then(function(){location.reload()}).catch(function(x){b.disabled=false;fail(x)});return}
var r=e.target.closest('[data-run]');if(r&&!r.disabled){r.disabled=true;vtSend('POST',r.getAttribute('data-run')).then(function(){vtSay('Started. Reload to see the result.')}).catch(function(x){r.disabled=false;fail(x)})}});
document.addEventListener('vt-pick',function(e){var v=e.detail.value,p=e.target.closest('[data-ws-setting]'),q=e.target.closest('[data-ws-field]'),m=e.target.closest('[data-ws-role]');
if(m){var w=m.getAttribute('data-who');(w?vtSend('PUT',api+'/members',{members:[{who:w,role:v}]}):vtSend('POST',api+'/grants',{role:v,subjectKind:'org',subjectId:m.getAttribute('data-org')})).then(function(){location.reload()}).catch(fail);return}
if(q){var b={};b[q.getAttribute('data-ws-field')]=v;vtSend('PUT',q.getAttribute('data-url'),b).then(function(){location.reload()}).catch(fail);return}
if(!p)return;var s={};s[p.getAttribute('data-ws-setting')]=pick(v);vtSend('PATCH',api,{settings:s}).then(function(){vtSay('Saved.')}).catch(fail)})})();`;

const SECTIONS: readonly (readonly [string, string])[] = [
  ['General', 'sp-general'],
  ['Members', 'sp-members'],
  ['Kinds of work', 'sp-kinds'],
  ['Connectors', 'sp-connectors'],
  ['Publications', 'sp-pubs'],
  ['Notifications', 'sp-notify'],
  ['Journal', 'sp-journal'],
  ['Authority', 'sp-authority'],
  ['Source and access', 'sp-access'],
  ['Activity', 'sp-activity'],
];

/** The settings a restricted area keeps: its name and place, its journal, and what happened in it. */
const AREA_SECTIONS: ReadonlySet<string> = new Set(['sp-general', 'sp-journal', 'sp-activity']);

export function spaceSettingsHtml(m: SpaceSettingsModel): string {
  const now = m.now ?? Date.now();
  const ws = m.workspace;
  const name = spaceName(ws, m.user.id);
  const owner = isWorkspaceOwner({ userId: m.user.id, admin: m.user.admin ?? false }, ws);
  const members = m.members ? membersSection(ws, m.members, m.invites ?? [], owner, m.user.id, m.setup.some((k) => k.door)) : '';
  const authority = m.authority ? `<section class="st-sec st-anchor" id="sp-authority"><div class="st-pad st-wrapped">${authoritySection(m.authority)}</div></section>` : '';
  const sisters = m.workspaces.filter((w) => w.id !== ws.id && w.kind === 'team' && !w.sister_id).map((w) => ({ slug: w.slug, name: w.name }));
  const access = `<section class="st-sec st-anchor" id="sp-access"><div class="st-pad st-wrapped">${sourceSettings(ws, m.source, { id: m.user.id, admin: m.user.admin ?? false }, sisters)}</div></section>`;
  // The restricted area is a part of its person's space (VAN-2025): none of a team space's setup, and nothing that sends its content out.
  const area = ws.kind === 'area';
  const sections = SECTIONS.filter(([, id]) => (area ? AREA_SECTIONS.has(id) : (id !== 'sp-members' || members) && (id !== 'sp-authority' || authority)) && (id !== 'sp-journal' || ws.kind === 'team' || owner));
  const general = generalSection({ workspace: ws, name, owner, scopes: m.scopes, setup: m.setup, guestLinks: m.guestLinks, ...(m.ownerPerson ? { ownerPerson: m.ownerPerson } : {}), ...(m.scope ? { scope: m.scope } : {}), ...(m.program ? { program: m.program } : {}) });
  const journal = ws.kind === 'team' || owner ? journalSection(ws, owner) : '';
  const parts = area ? `${general}${journal}${activitySection(m.activity, now)}` : `${general}${members}${kindsSection(ws, m.setup)}${connectorsSection(ws, m.sources, m.connectorApproval, now)}${publicationsSection(ws, m.publications, m.approvalRequired, now)}${notificationsSection(ws)}${journal}${authority}${access}${activitySection(m.activity, now)}`;
  const sub = area ? 'Only you and your own agents see this area. An org admin turns it on and off.' : owner ? 'Members, work, connectors, publishing, and who approves its decisions.' : 'How this space is set. Its owner and authors change it.';
  const body = `<div data-space-slug="${escapeHtml(ws.slug)}" hidden></div>${pageHeader({ tile: { form: 'space', name, slug: ws.slug }, title: name, sub: [sub] })}${lockLine(ws, m.source)}
${parts}`;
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
