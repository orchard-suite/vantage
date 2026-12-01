/**
 * A workspace's Settings tab (VAN-3068): how its work is set up. Each kind
 * of work it defines is listed here, never under its documents: its
 * prefix, its lifecycle in the flow editor, and the file that keeps it.
 * The roadmap itself is drawn from the items on the Work tab.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import { escapeHtml } from './html.ts';
import { ico } from './icons.ts';
import { BACKGROUND_WRITERS, backgroundWritersOn } from '../journal/writers.ts';

export interface KindSetup {
  readonly prefix: string;
  readonly name: string;
  /** The kind's lifecycle in the flow editor. */
  readonly flow: string;
  /** The document that keeps its definition, when it has one. */
  readonly document?: string;
  readonly items: number;
}

/** A team workspace's journal switch (VAN-3083): off by default, turned on by its owner or an org admin; the workspace agent's journal job writes it. */
function journalSwitch(ws: AccessibleWorkspace, owner: boolean): string {
  if (ws.kind === 'personal') return backgroundSwitch(ws, owner);
  if (ws.kind !== 'team') return '';
  const on = ws.settings['journal'] === 'on';
  const words = 'A journal of one page a day, written by the workspace agent. Until that agent ships, nobody writes it.';
  const control = owner
    ? `<label class="sr-only" for="ws-journal">Journal</label><select class="field" id="ws-journal" data-setting="journal" data-api="/api/v1/workspaces/${encodeURIComponent(ws.slug)}"><option value="off"${on ? '' : ' selected'}>Off</option><option value="on"${on ? ' selected' : ''}>On</option></select>`
    : `<span class="pill">${on ? 'On' : 'Off'}</span>`;
  return `<h3 class="sub-head">Journal</h3><div class="rows"><div class="mem-row"><span class="avatar" aria-hidden="true">${ico('book', 14)}</span><div class="pub-what"><b>Journal</b><span>${words}${owner ? '' : ' Only the owner and org admins change this.'}</span></div>${control}</div></div>`;
}

/** A personal workspace's background writers (VAN-2018): off by default; on, a delegation's or a routine's run may write its journal, and each version names the run. */
function backgroundSwitch(ws: AccessibleWorkspace, owner: boolean): string {
  const on = backgroundWritersOn(ws);
  const words = 'Your own sessions write your journal. Turn this on to let background runs, a standing delegation or a routine, write it too; each version they write names the run.';
  const control = owner
    ? `<label class="sr-only" for="ws-journal-bg">Background writers</label><select class="field" id="ws-journal-bg" data-setting="${BACKGROUND_WRITERS}" data-api="/api/v1/workspaces/${encodeURIComponent(ws.slug)}"><option value="off"${on ? '' : ' selected'}>Off</option><option value="on"${on ? ' selected' : ''}>On</option></select>`
    : `<span class="pill">${on ? 'On' : 'Off'}</span>`;
  return `<h3 class="sub-head">Journal</h3><div class="rows"><div class="mem-row"><span class="avatar" aria-hidden="true">${ico('book', 14)}</span><div class="pub-what"><b>Background writers</b><span>${words}</span></div>${control}</div></div>`;
}

/** `source` is the workspace's source and access part (mirror-view.ts), first; `authority` who rules its records and who reads it (authority.ts), last; `owner` whether the reader may turn its journal on. */
export function settingsTab(ws: AccessibleWorkspace, kinds: readonly KindSetup[], source = '', authority = '', owner = false): string {
  const intro = `<div class="tab-intro"><h2 id="t-head">Settings</h2><p>How this workspace is set up: where its work comes from, whether it takes changes, and its kinds of work, and who rules its records. A kind of work is its prefix, its lifecycle, its labels, and its delivery path; edit it in its flow. Its roadmap is never made by hand: the Work tab draws it from the items.</p></div>`;
  const add = ws.role === 'author' ? `<p><a class="btn" href="/w/${encodeURIComponent(ws.slug)}/flow/new">New kind of work</a></p>` : '';
  const rows = kinds.map((k) => `<div class="dec-row"><span class="ref">${escapeHtml(k.prefix)}</span><span class="t"><b>${escapeHtml(k.name)}</b><span>${k.items} item${k.items === 1 ? '' : 's'} · <a class="link" href="${escapeHtml(k.flow)}">Edit its flow</a>${k.document ? ` · <a class="link" href="${escapeHtml(k.document)}">Its definition</a>` : ''} · <a class="link" href="/w/${encodeURIComponent(ws.slug)}?tab=work&amp;kind=${encodeURIComponent(k.prefix)}">Its work</a></span></span></div>`);
  const body = rows.length ? `<section class="lib" aria-labelledby="s-kinds"><div class="lib-head"><h2 id="s-kinds">Kinds of work <span class="tally">${rows.length}</span></h2></div><div class="rows">${rows.join('')}</div></section>` : '<p class="none-here">No kind of work here yet.</p>';
  return `<section aria-labelledby="t-head">${intro}${source}${add}${body}${journalSwitch(ws, owner)}${authority}</section>`;
}
