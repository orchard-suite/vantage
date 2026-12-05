/**
 * The Settings home at /settings: every settings page in the nav's order,
 * one row each, so a phone (where the nav gives way to the page) drills in
 * from here, and a wide screen sees what each holds. Every space the reader
 * owns is listed, not only the first few the nav names.
 */
import { escapeHtml } from './html.ts';
import { ico, type IconName } from './icons.ts';
import { markTile, pageHeader } from './grammar.ts';
import { ownedSpaces, settingsPage, type SettingsFrame } from './settings-nav.ts';
import { ACCOUNT_LINKS, ADMIN_LINKS, spaceSettingsHref, type AdminPage } from './settings-model.ts';

const ACCOUNT_LINE: Record<string, string> = {
  preferences: 'The look, density, dates, names, start page, and your deputy',
  notifications: 'What reaches your email, and what waits on the Desk',
  tokens: 'Your agents, tokens, apps, and how to connect an agent',
  jobs: 'The agent jobs that work for you or in your spaces, and their switches',
};

const ADMIN_LINE: Record<AdminPage, string> = {
  overview: 'What needs an admin first, and how the hub is used',
  people: 'Everyone who signed in, and what they own',
  workspaces: 'Every workspace, by what it holds on disk',
  access: 'Who reads what, view as someone, guests',
  governance: 'Findings, who rules each workspace, records waiting',
  revisions: 'What the hub model spent, against its limits',
  spend: 'What agent runs cost, by agent and by space',
  jobs: 'Install agent jobs into workspaces, and what each one spends',
  load: 'What the hub spends its time on and holds, with budgets',
  flows: 'What comes in through connectors and goes out in publications',
  hub: 'Organization pins and how the deployment is set',
};

function item(href: string, tile: string, title: string, line: string): string {
  return `<a class="st-mi" href="${escapeHtml(href)}">${tile}<span class="t"><b>${escapeHtml(title)}</b><small>${escapeHtml(line)}</small></span><span class="r"></span>${ico('right', 14)}</a>`;
}

const tile = (icon: IconName): string => `<span class="ptile" aria-hidden="true">${ico(icon, 14)}</span>`;

export function settingsHomeHtml(m: SettingsFrame): string {
  const owned = ownedSpaces(m);
  const account = ACCOUNT_LINKS.map(([page, label, icon, href]) => item(href, tile(icon), label, ACCOUNT_LINE[page] ?? '')).join('');
  const spaces = owned.length
    ? `<h2 class="st-hsec" id="spaces">Spaces you own <span class="n">${owned.length}</span></h2><div class="st-mg">${owned.map((w) => item(spaceSettingsHref(w.slug), markTile({ form: 'space', name: w.name, slug: w.slug }), w.name, 'Members, connectors, publications, who rules its records')).join('')}</div>`
    : '';
  const admin = m.user.admin ? `<h2 class="st-hsec">Admin</h2><div class="st-mg">${ADMIN_LINKS.map(([page, label, icon, href]) => item(href, tile(icon), label, ADMIN_LINE[page])).join('')}</div>` : '';
  const body = `${pageHeader({ tile: { form: 'settings' }, title: 'Settings', sub: [m.user.admin ? 'Your account, the spaces you own, and the hub’s admin.' : 'Your account and the spaces you own.'] })}
<h2 class="st-hsec">Your account</h2><div class="st-mg">${account}</div>${spaces}${admin}`;
  return settingsPage(m, { title: 'Settings', on: { account: 'menu' }, body });
}
