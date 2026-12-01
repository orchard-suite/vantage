/**
 * The banner every page carries while an org admin views the hub as
 * someone else (VAN-2019): who, that it only reads, a switcher to pick
 * another person, and Exit. Both forms act as the admin.
 */
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { VIEW_AS_EXIT_PATH, VIEW_AS_PATH } from '../auth/view-as.ts';

/** The person viewed, and everyone the admin may switch to. */
export interface Viewing {
  readonly id: string;
  readonly name: string;
  readonly email?: string;
  readonly people: readonly { readonly id: string; readonly name: string; readonly email: string | null }[];
}

export function viewingBanner(v: Viewing, extra = ''): string {
  const options = v.people.map((p) => `<option value="${escapeHtml(p.id)}"${p.id === v.id ? ' selected' : ''}>${escapeHtml(p.name)}${p.email && p.email !== p.name ? ` (${escapeHtml(p.email)})` : ''}</option>`).join('');
  return `<div class="banner warn view-as${extra ? ` ${extra}` : ''}" role="status" aria-label="Viewing as someone else">${ico('user', 15)}<span class="va-who">Viewing as <b>${escapeHtml(v.name)}</b>${v.email ? ` (${escapeHtml(v.email)})` : ''}. Read-only: nothing changes while you look.</span><form class="va-switch" method="post" action="${VIEW_AS_PATH}"><label class="sr-only" for="va-person">Someone else to view as</label><select class="field" id="va-person" name="person">${options}</select><button class="btn sm">Switch</button></form><form method="post" action="${VIEW_AS_EXIT_PATH}"><button class="btn sm primary">Exit</button></form></div>`;
}

export const VIEW_AS_CSS = `
.view-as{align-items:center;flex-wrap:wrap;margin:0;border-radius:0;border-width:0 0 1px}
.view-as svg{margin-top:0}
.view-as .va-who{flex:1 1 240px;min-width:0}
.view-as form{display:flex;align-items:center;gap:6px;margin:0}
.view-as select{width:auto;max-width:260px;height:28px;font-size:12.5px}
.va-start{display:inline-flex;margin:0}
.va-cell{text-align:right;white-space:nowrap}
.view-as.va-float{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:1000;width:min(720px,calc(100vw - 32px));border-width:1px;border-radius:var(--r-ml);box-shadow:var(--shadow3)}
`;

/** A View as button for one person, on Access and their admin page. */
export function viewAsButton(personId: string, name: string, cls = 'btn sm'): string {
  return `<form class="va-start" method="post" action="${VIEW_AS_PATH}"><input type="hidden" name="person" value="${escapeHtml(personId)}"><button class="${cls}" title="${escapeHtml(`See the whole hub as ${name} sees it, read-only, to check what their access shows them`)}">View as</button></form>`;
}
