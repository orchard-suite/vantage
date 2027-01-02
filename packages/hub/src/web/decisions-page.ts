/**
 * What every page that shows decision records shares (records-page.ts,
 * record-view.ts, the Desk): Markdown bodies rendered with raw HTML shown
 * as text, where a citation or a key becomes a link to its thing
 * (VAN-0005), and what a proposal waits for.
 */
import { renderDoc, type DocAttached } from '@vantage/render';
import { asideOf, splitKeys, type KeyLinks } from '@vantage/model';
import { escapeHtml } from './html.ts';
import type { Decision } from '../decisions/types.ts';

/** Markdown to HTML, with each citation and key a link to its thing, or plain text when it names nothing the reader may open. */
export function bodyHtml(id: string, markdown: string, links: KeyLinks, attached?: DocAttached): string {
  if (!markdown.trim()) return '<p class="none">None recorded.</p>';
  return renderDoc(id, markdown, undefined, undefined, links, attached).html;
}

/** Plain words as HTML, with each key that resolves a link to its thing. */
export function keyedHtml(text: string, links: KeyLinks, titled = false): string {
  const pieces = splitKeys(text);
  return pieces
    .map((p, i) => {
      if ('text' in p) return escapeHtml(p.text);
      const hit = links.get(p.key);
      const next = pieces[i + 1];
      if (!hit) return p.key;
      const link = `<a class="key" href="${escapeHtml(hit.url)}"${hit.title ? ` title="${escapeHtml(`${p.key} ${hit.title}`)}"` : ''}>${escapeHtml(`${p.key}${asideOf(hit, next && 'text' in next ? next.text : '')}`)}</a>`;
      // A line about an event names the item it touched by key and title, so the reader knows it without a hover.
      return titled && hit.title ? `${link} <span class="key-t">${escapeHtml(hit.title)}</span>` : link;
    })
    .join('');
}

/** Every citation, item, and key a body's Markdown names, so the page resolves them before it draws. */
export function keysOf(...markdown: readonly string[]): string[] {
  const out = new Set<string>();
  for (const md of markdown) {
    const page = renderDoc('x', md);
    for (const k of [...page.decisions, ...page.items, ...page.keys, ...page.terms]) out.add(k);
  }
  return [...out];
}

/** The Markdown of a record's body, every part of it. */
export const recordMarkdown = (d: Decision): string[] => [d.context, d.decision, d.design, d.consequences, ...d.alternatives.flatMap((a) => [a.option, a.rejected])];

/** Who the reader rules as: a person the record waits on, or an admin acting for them (VAN-3073). */
export type RulingAs = boolean | 'admin';

/** What a proposal waits for, in words: its rulers, how many must accept, and how many have (VAN-2016). */
export function waitingWords(d: Pick<Decision, 'waitsOn' | 'owner'>): string {
  const w = d.waitsOn;
  if (!w) return d.owner ? `Proposed. Waiting for ${d.owner} to accept or decline it.` : 'Proposed. Waiting for its decision makers to accept or decline it.';
  if (!w.rulers.length) return `Proposed. Nobody can approve this yet. Ask an admin.${w.escalated ? ' It is overdue, so the level above can approve it too.' : ''}`;
  const many = w.needs > 1 ? ` It needs ${w.needs} approvals and has ${w.approvals.length}.` : '';
  return `Proposed. Waiting for ${w.needs === 1 && w.rulers.length > 1 ? 'one of ' : ''}${w.rulers.join(', ')} to accept or decline it.${many}${w.escalated ? ' It is overdue, so the level above can approve it too.' : ''}`;
}
