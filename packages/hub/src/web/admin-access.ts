/**
 * The admin Access page, at /admin/access (VAN-2017): a person lookup that
 * answers everything one person reads, authors, rules, and holds; then
 * people and their rights, teams with their members and where they came
 * from, every workspace's grants, tokens and their reach, standing
 * delegations in force, and deputies. Rights are changed where they always
 * were: a person's page, a workspace's Members tab, the Account page.
 */
import type { Access, Reach } from '../governance/access.ts';
import { escapeHtml } from './html.ts';
import { plural } from './library.ts';
import { adminPage, type AdminFrame } from './admin-kit.ts';
import { personHref } from './admin.ts';
import { who } from './people.ts';
import { viewAsButton } from './view-as-banner.ts';
import { VIEW_AS_PATH } from '../auth/view-as.ts';

export interface AccessModel extends AdminFrame {
  readonly a: Access;
  readonly reach?: Reach;
}

const table = (head: readonly string[], rows: readonly string[], none: string): string =>
  rows.length ? `<div class="gov-scroll"><table class="gov-table"><thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.join('')}</tbody></table></div>` : `<p class="none-line">${none}</p>`;

const when = (d: Date | null): string => (d ? escapeHtml(new Date(d).toISOString().slice(0, 10)) : 'Never');

function lookup(m: AccessModel): string {
  const options = m.a.people.filter((p) => !p.disabled).map((p) => `<option value="${escapeHtml(p.id)}"${m.reach?.person.id === p.id ? ' selected' : ''}>${escapeHtml(p.name)} (${escapeHtml(p.label)})</option>`);
  return `<form class="adm-find" method="get" action="/admin/access"><label class="sr-only" for="acc-person">A person</label><select class="field" id="acc-person" name="person">${options.join('')}</select><button class="btn sm">What they reach</button><button class="btn sm" formmethod="post" formaction="${VIEW_AS_PATH}" title="See the whole hub as this person sees it, read-only">View as</button></form>`;
}

function reach(r: Reach, me: string): string {
  const ws = table(['Workspace', 'Role', 'Through'], r.workspaces.map((w) => `<tr><td><a class="link" href="/w/${encodeURIComponent(w.slug)}">${escapeHtml(w.name)}</a></td><td>${escapeHtml(w.role)}</td><td>${escapeHtml(w.via)}</td></tr>`), 'No workspace.');
  const rules = table(
    ['Workspace', 'Rules'],
    r.rules.map((x) => `<tr><td><a class="link" href="/w/${encodeURIComponent(x.workspace.slug)}?tab=settings#authority">${escapeHtml(x.workspace.name)}</a></td><td>${x.plain && x.lines ? 'Every record' : x.plain ? 'Records that set no line' : 'Records that set a line'}</td></tr>`),
    'They rule no workspace’s records.',
  );
  const held = [
    ...r.delegations.map((d) => `<li>delegations/${d.number}: ${escapeHtml(d.agent)} for ${who(d.forPerson)} over ${escapeHtml(d.over)}, until ${escapeHtml(d.ends)}</li>`),
    ...r.tokens.map((t) => `<li>Token ${escapeHtml(t.name)} (${escapeHtml(t.kind)}): ${escapeHtml(t.reach)}</li>`),
    ...r.deputies.map((d) => `<li>Deputy: ${who(d.deputy)} for ${who(d.ruler)} until ${escapeHtml(d.until)}</li>`),
  ];
  return `<section class="adm-sec" aria-labelledby="s-reach"><h2 class="sec" id="s-reach">What ${escapeHtml(r.person.name)} reaches</h2><p class="sec-note">${r.person.admin ? 'An org admin: they open every workspace from the admin console, and may rule for an owner with the history saying so. Below is what they reach as themselves.' : 'Worked out by the same checks the hub runs when they act.'} <a class="link" href="${personHref(r.person.id)}">Their page</a></p>${r.person.id !== me ? `<div class="adm-tools">${viewAsButton(r.person.id, r.person.name)}</div>` : ''}
<h3 class="pol-h">Opens <span class="tally">${r.workspaces.length}</span></h3>${ws}
<h3 class="pol-h">Rules records in <span class="tally">${r.rules.length}</span></h3>${rules}
<h3 class="pol-h">Holds</h3>${held.length ? `<ul class="pol-aud">${held.join('')}</ul>` : '<p class="none-line">No delegation, token, or deputy.</p>'}</section>`;
}

export function adminAccessHtml(m: AccessModel): string {
  const a = m.a;
  const head = `<header class="adm-head"><div><h1>Access</h1><p class="adm-sum">${plural(a.people.filter((p) => !p.disabled).length, 'person', 'people')}, ${plural(a.teams.length, 'team')}, ${plural(a.grants.length, 'grant')}, ${plural(a.tokens.length, 'live token')}, and ${plural(a.delegations.length, 'delegation')} in force.</p></div><div class="adm-tools">${lookup(m)}<a class="btn sm" href="/admin/governance">Governance</a></div></header>`;
  const people = table(
    ['Person', 'Rights', 'Teams', '<span class="sr-only">Look through their eyes</span>'],
    a.people.map((p) => `<tr><td><a class="link" href="${personHref(p.id)}"><b>${escapeHtml(p.name)}</b></a><br><span class="pol-from">${escapeHtml(p.label)}</span></td><td>${[p.admin ? '<span class="pill info">Org admin</span>' : '', p.reader && !p.admin ? '<span class="pill info">Org reader</span>' : '', p.makesWorkspaces ? '<span class="pill">Makes team workspaces</span>' : '', p.disabled ? '<span class="pill bad">Disabled</span>' : '', p.pending ? '<span class="pill">Not signed in yet</span>' : ''].join(' ')}</td><td>${escapeHtml(p.teams.join(', '))}</td><td class="va-cell">${!p.disabled && p.id !== m.user.id ? viewAsButton(p.id, p.name) : ''}</td></tr>`),
    'Nobody has signed in.',
  );
  const teams = table(
    ['Team', 'From', 'Members', 'Workspaces'],
    a.teams.map((t) => `<tr><td><b>${escapeHtml(t.name)}</b><br><span class="pol-from">team:${escapeHtml(t.slug)}</span></td><td>${t.group ? `identity group ${escapeHtml(t.group)}` : 'kept in the hub'}</td><td>${escapeHtml(t.members.join(', ') || 'Nobody')}</td><td>${t.workspaces}</td></tr>`),
    'No team. Teams come from the identity provider’s groups, or are kept here.',
  );
  const grants = table(
    ['Workspace', 'Role', 'To'],
    a.grants.map((g) => `<tr><td><a class="link" href="/w/${encodeURIComponent(g.workspace)}?tab=members">${escapeHtml(g.workspaceName)}</a></td><td>${g.role === 'author' ? '<span class="pill info">Author</span>' : '<span class="pill">Viewer</span>'}</td><td>${who(g.who)}</td></tr>`),
    'No grant: every workspace is open to its owner alone.',
  );
  const tokens = table(
    ['Token', 'Made by', 'Reaches', 'Last used', 'Expires'],
    a.tokens.map((t) => `<tr><td><b>${escapeHtml(t.name)}</b><br><span class="pol-from">${escapeHtml(t.kind)}${t.agent ? `, ${escapeHtml(t.agent)}` : ''}</span></td><td>${who(t.maker)}</td><td>${escapeHtml(t.reach)}</td><td>${when(t.lastUsed)}</td><td>${t.expires ? when(t.expires) : 'Never'}</td></tr>`),
    'No live token.',
  );
  const delegations = table(
    ['Delegation', 'Agent', 'For', 'Granted by', 'Over', 'May do alone', 'Ends'],
    a.delegations.map((d) => `<tr><td>delegations/${d.number}</td><td>${escapeHtml(d.agent)}</td><td>${who(d.forPerson)}</td><td>${who(d.grantedBy)}</td><td>${escapeHtml(d.over)}</td><td>${escapeHtml(d.acts.join('; '))}</td><td>${escapeHtml(d.ends)}</td></tr>`),
    'No standing delegation in force.',
  );
  const deputies = table(['Rules for', 'Deputy', 'Until'], a.deputies.map((d) => `<tr><td>${who(d.ruler)}</td><td>${who(d.deputy)}</td><td>${escapeHtml(d.until)}</td></tr>`), 'No deputy in force.');
  const body = `${head}${m.reach ? reach(m.reach, m.user.id) : ''}
<section class="adm-sec" aria-labelledby="s-people"><h2 class="sec" id="s-people">People <span class="tally">${a.people.length}</span></h2>${people}</section>
<section class="adm-sec" aria-labelledby="s-teams"><h2 class="sec" id="s-teams">Teams <span class="tally">${a.teams.length}</span></h2><p class="sec-note">A ruling policy names a team as team:&lt;name&gt;; its members rule as themselves.</p>${teams}</section>
<section class="adm-sec" aria-labelledby="s-grants"><h2 class="sec" id="s-grants">Grants <span class="tally">${a.grants.length}</span></h2><p class="sec-note">Who reads and authors each team workspace beside its owner. Change one on the workspace's Members tab.</p>${grants}</section>
<section class="adm-sec" aria-labelledby="s-tokens"><h2 class="sec" id="s-tokens">Tokens <span class="tally">${a.tokens.length}</span></h2>${tokens}</section>
<section class="adm-sec" aria-labelledby="s-del"><h2 class="sec" id="s-del">Standing delegations <span class="tally">${a.delegations.length}</span></h2><p class="sec-note">What an agent may do alone. Ruling on a decision record needs rule in the delegation and agents: true in the record's ruling policy.</p>${delegations}</section>
<section class="adm-sec" aria-labelledby="s-dep"><h2 class="sec" id="s-dep">Deputies <span class="tally">${a.deputies.length}</span></h2>${deputies}</section>`;
  return adminPage(m, 'Access · Admin', [['Access', '']], body);
}
