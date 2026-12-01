/**
 * A workspace's Settings tab (VAN-3068): how its work is set up. Each kind
 * of work it defines is listed here, never under its documents: its
 * prefix, its lifecycle in the flow editor, and the file that keeps it.
 * The roadmap itself is drawn from the items on the Work tab.
 */
import type { AccessibleWorkspace } from '../authz.ts';
import { escapeHtml } from './html.ts';

export interface KindSetup {
  readonly prefix: string;
  readonly name: string;
  /** The kind's lifecycle in the flow editor. */
  readonly flow: string;
  /** The document that keeps its definition, when it has one. */
  readonly document?: string;
  readonly items: number;
}

/** `source` is the workspace's source and access part (mirror-view.ts), first; `authority` who rules its records and who reads it (authority.ts), last. */
export function settingsTab(ws: AccessibleWorkspace, kinds: readonly KindSetup[], source = '', authority = ''): string {
  const intro = `<div class="tab-intro"><h2 id="t-head">Settings</h2><p>How this workspace is set up: where its work comes from, whether it takes changes, and its kinds of work, and who rules its records. A kind of work is its prefix, its lifecycle, its labels, and its delivery path; edit it in its flow. Its roadmap is never made by hand: the Work tab draws it from the items.</p></div>`;
  const add = ws.role === 'author' ? `<p><a class="btn" href="/w/${encodeURIComponent(ws.slug)}/flow/new">New kind of work</a></p>` : '';
  const rows = kinds.map((k) => `<div class="dec-row"><span class="ref">${escapeHtml(k.prefix)}</span><span class="t"><b>${escapeHtml(k.name)}</b><span>${k.items} item${k.items === 1 ? '' : 's'} · <a class="link" href="${escapeHtml(k.flow)}">Edit its flow</a>${k.document ? ` · <a class="link" href="${escapeHtml(k.document)}">Its definition</a>` : ''} · <a class="link" href="/w/${encodeURIComponent(ws.slug)}?tab=work&amp;kind=${encodeURIComponent(k.prefix)}">Its work</a></span></span></div>`);
  const body = rows.length ? `<section class="lib" aria-labelledby="s-kinds"><div class="lib-head"><h2 id="s-kinds">Kinds of work <span class="tally">${rows.length}</span></h2></div><div class="rows">${rows.join('')}</div></section>` : '<p class="none-here">No kind of work here yet.</p>';
  return `<section aria-labelledby="t-head">${intro}${source}${add}${body}${authority}</section>`;
}
