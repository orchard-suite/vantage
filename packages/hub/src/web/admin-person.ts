/**
 * One person in the admin console, at /admin/people/:id: what they own and
 * what it holds, every other workspace they can open with the role and the
 * grant that lets them in, and their rights on the hub (admin, team
 * workspaces, disabled), which an admin changes here.
 */
import type { AdminMembership, AdminPerson, AdminWorkspace } from './admin-data.ts';
import { escapeHtml } from './html.ts';
import { pageHeader } from './grammar.ts';
import { plural } from './library.ts';
import { act, adminPage, bytes, diskBar, diskKey, type AdminFrame } from './admin-kit.ts';
import { workspaceList, wsAdminHref, wsTone } from './admin.ts';
import { dayOf } from '../day.ts';
import { viewAsButton } from './view-as-banner.ts';

export interface AdminPersonModel extends AdminFrame {
  readonly granted: boolean;
  readonly person: AdminPerson;
  readonly owned: readonly AdminWorkspace[];
  readonly memberships: readonly AdminMembership[];
}

function memberList(list: readonly AdminMembership[]): string {
  if (!list.length) return '<p class="none-line">No workspace beyond their own.</p>';
  return `<ul class="a-rows a-table">${list
    .map(
      (m) =>
        `<li><a class="a-row m-cols" href="${wsAdminHref(m.workspace.slug)}"><span class="l-name"><b><i class="a-dot tone-${wsTone(m.workspace)}" aria-hidden="true"></i>${escapeHtml(m.workspace.name)}</b><span class="l-sub">${m.workspace.kind === 'personal' ? `Personal space of ${escapeHtml(m.workspace.owner ?? 'someone no longer here')}` : `Owned by ${escapeHtml(m.workspace.owner ?? 'nobody')}`}</span></span><span><span class="pill${m.role === 'author' ? ' info' : ''}">${m.role === 'author' ? 'Author' : 'Viewer'}</span></span><span class="l-sub">through ${escapeHtml(m.via)}</span><span class="a-num">${plural(m.workspace.diagrams, 'diagram')}</span></a></li>`,
    )
    .join('')}</ul>`;
}

export function adminPersonHtml(m: AdminPersonModel): string {
  const now = m.now ?? Date.now();
  const p = m.person;
  const self = p.id === m.user.id;
  const url = `/api/v1/admin/users/${encodeURIComponent(p.id)}`;
  const area = p.disabled ? '' : act(p.area ? 'Turn off restricted area' : 'Turn on restricted area', 'PATCH', url, { area: !p.area }, '', p.area ? `Turn off ${self ? 'your' : `${p.name}'s`} restricted area? It is archived whole, and turning it on again brings it back.` : `Give ${self ? 'yourself' : p.name} a restricted area? A hidden space only they open: no admin's reach, no search, and no agent list shows it, and nothing in it leaves the hub.`);
  const tools = self
    ? `<span class="pill">You</span>${area}`
    : [
        area,
        p.disabled ? '' : viewAsButton(p.id, p.name),
        m.granted && !p.admin ? act(p.workspaceCreator ? 'Stop team workspaces' : 'Let make team workspaces', 'PATCH', url, { workspaceCreator: !p.workspaceCreator }) : '',
        act(p.admin ? 'Remove admin' : 'Make admin', 'PATCH', url, { admin: !p.admin }, '', p.admin ? '' : `Make ${p.name} an org admin? They can open and change every workspace.`),
        p.admin ? '' : act(p.reader ? 'Remove org reader' : 'Make org reader', 'PATCH', url, { reader: !p.reader }, '', p.reader ? '' : `Make ${p.name} an org reader? They can open every workspace as a viewer and change nothing there.`),
        act(p.disabled ? 'Enable' : 'Disable', 'PATCH', url, { disabled: !p.disabled }, p.disabled ? 'primary' : 'ghost', p.disabled ? '' : `Disable ${p.name}? Their tokens and guest links stop working, and their personal space passes to you.`),
      ].join('');
  const pills = [p.admin ? '<span class="pill info">Org admin</span>' : '', p.reader && !p.admin ? '<span class="pill info">Org reader</span>' : '', m.granted && p.workspaceCreator && !p.admin ? '<span class="pill">Makes team workspaces</span>' : '', p.disabled ? '<span class="pill bad">Disabled</span>' : ''].join('');
  const head = `${pageHeader({ tile: { form: 'person', who: p.email ?? p.name }, title: p.name, sub: [escapeHtml(p.email ?? 'No email'), `First signed in ${dayOf(p.createdAt)}`, `<a class="link" href="/admin/access?person=${encodeURIComponent(p.id)}">Everything they reach and rule</a>`, pills], actions: tools })}`;
  const sum = `<p class="adm-sum">Owns ${plural(p.owns, 'workspace')} holding <b class="a-num">${bytes(p.bytes)}</b> and ${plural(p.diagrams, 'diagram')}. Made ${plural(p.made, 'diagram')} anywhere. Can open ${plural(p.memberOf, 'other workspace')}.</p>`;
  const disk = p.bytes ? `<div class="adm-disk">${diskBar(p.disk, p.bytes, `${bytes(p.bytes)} on disk by kind`)}${diskKey(p.disk)}</div>` : '';
  const body = `${head}${sum}${disk}
<section class="adm-sec" aria-labelledby="s-owns"><h2 class="sec" id="s-owns">Owns <span class="tally">${m.owned.length}</span></h2>${workspaceList(m.owned, now, { owner: false })}</section>
<section class="adm-sec" aria-labelledby="s-member"><h2 class="sec" id="s-member">Can also open <span class="tally">${m.memberships.length}</span></h2><p class="sec-note">Workspaces they do not own, with the best role a grant gives them and the grant it comes from.</p>${memberList(m.memberships)}</section>`;
  return adminPage(m, 'people', p.name, [[p.name, '']], body);
}
