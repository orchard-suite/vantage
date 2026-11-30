/**
 * A program in the browser (VAN-0003): the card the text space answers at
 * `program/<scope>`, and one part whole with `?part=`. A call an agent
 * would make to read more is a link here, so a person and an agent read
 * the same answer.
 */
import { escapeHtml } from './html.ts';
import type { KeyLinks } from '@vantage/model';
import { bodyHtml } from './decisions-page.ts';

/** The card's calls as links: a part of this program, the program of a scope under it, and its runs. */
export function programLinks(id: string, markdown: string): string {
  return markdown
    .replace(/more: vantage_read program\/([^#\s]+)#([a-z-]+)(?: \([^)]*\))?/g, (_m, scope: string, part: string) => `[more](/program/${encodeURIComponent(scope)}?part=${part})`)
    .replace(/vantage_outline program\/([^\s;,)]+)/g, (_m, scope: string) => `[program/${scope}](/program/${encodeURIComponent(scope)})`)
    .replace(/more: vantage_read runs\/([^\s;,)#]+)/g, (_m, scope: string) => `[runs](/runs/${encodeURIComponent(scope)})`);
}

export function programBody(id: string, text: string, part: string | undefined, links: KeyLinks): string {
  const m = /^---\n([\s\S]*?)\n---\n?([\s\S]*)$/.exec(text);
  const head = (m?.[1] ?? '').split('\n').filter((l) => /^[a-z_]+: /.test(l) && !l.startsWith('link:')).map((l) => `<div><span class="caps">${escapeHtml(l.slice(0, l.indexOf(':')))}</span><b>${escapeHtml(l.slice(l.indexOf(':') + 2))}</b></div>`);
  const md = programLinks(id, m?.[2] ?? text.split('\n').slice(1).join('\n'));
  const back = part ? `<p><a href="/program/${encodeURIComponent(id)}">Back to the whole program</a></p>` : '';
  const title = part ? (text.split('\n')[0] ?? '').replace(/^program\/[^:]+: /, '') : 'Program';
  return `<div class="dec-page"><header class="dec-head"><span class="ref">program/${escapeHtml(id)}${part ? `#${escapeHtml(part)}` : ''}</span><h1>${escapeHtml(title)}</h1></header>${head.length ? `<div class="dec-meta">${head.join('')}</div>` : ''}<article class="dec-body">${back}${bodyHtml('program', md, links)}</article></div>`;
}
