/**
 * A scope's status edition in the browser (VAN-3031): the edition the
 * text space answers at `status/<scope>`, its facts and its words as one
 * page, with the editions before it. An agent reads and writes the same
 * text through the verbs.
 */
import { escapeHtml } from './html.ts';
import type { KeyLinks } from '@vantage/model';
import { bodyHtml } from './decisions-page.ts';

export function statusBody(address: string, text: string, editions: readonly string[], links: KeyLinks): string {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  const head = (m?.[1] ?? '').split('\n').filter((l) => /^[a-z_]+: /.test(l)).map((l) => `<div><span class="caps">${escapeHtml(l.slice(0, l.indexOf(':')).replace('_', ' '))}</span><b>${escapeHtml(l.slice(l.indexOf(':') + 2))}</b></div>`);
  const others = editions.length ? `<h2>Editions</h2><ul class="dec-links">${editions.map((e) => `<li><code>${escapeHtml(e)}</code></li>`).join('')}</ul>` : '';
  return `<div class="dec-page"><header class="dec-head"><span class="ref">${escapeHtml(address)}</span><h1>Status</h1></header><div class="dec-meta">${head.join('')}</div><article class="dec-body">${bodyHtml('status', m?.[2] ?? text, links)}${others}</article></div>`;
}
