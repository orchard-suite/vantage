/**
 * The banner every page carries while a Platform admin views the hub as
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
  const who = `Viewing as ${escapeHtml(v.name)}${v.email ? ` (${escapeHtml(v.email)})` : ''}. Read-only: nothing changes while you look.`;
  return `<div class="alert warn view-as${extra ? ` ${extra}` : ''}" role="status" aria-label="Viewing as someone else"><div class="alert-line">${ico('user', 14)}<span class="alert-t" title="${who}">${who}</span><details class="va-pick"><summary class="alert-more">Switch</summary><form class="va-switch" method="post" action="${VIEW_AS_PATH}"><label for="va-person">Someone else to view as</label><select class="field" id="va-person" name="person">${options}</select><button class="btn sm">Switch</button></form></details><form method="post" action="${VIEW_AS_EXIT_PATH}"><button class="btn sm primary">Exit</button></form></div></div>`;
}

export const VIEW_AS_CSS = `
.view-as{margin:0;border-radius:0;border-width:0 0 1px}
.view-as form{display:flex;align-items:center;gap:6px;margin:0}
.view-as select{width:auto;max-width:260px;height:28px;font-size:12.5px}
.va-switch{flex-wrap:wrap}
.va-pick{position:relative;flex:none}
.va-pick>summary{display:inline-flex;align-items:center;list-style:none}
.va-pick>summary::-webkit-details-marker{display:none}
.va-pick>form{position:absolute;right:0;top:calc(100% + 4px);z-index:30;width:max-content;max-width:calc(100vw - 32px);padding:10px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--raise);color:var(--ink);box-shadow:var(--shadow3)}
.va-start{display:inline-flex;margin:0}
.va-cell{text-align:right;white-space:nowrap}
.view-as.va-float{position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:1000;width:min(720px,calc(100vw - 32px));border-width:1px;border-radius:var(--r-ml);box-shadow:var(--shadow3)}
`;
