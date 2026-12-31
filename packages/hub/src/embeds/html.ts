/**
 * A page's words cut out of their own page (VAN-3047): one section of it,
 * by its heading, and its links made to stand on another page. What a
 * reader's own page fills in from its document (a box, a view, a figure)
 * is filled in here from the document the words came from.
 */
import type { DocumentRow } from '../documents/repo.ts';

/** The document the words come from: where it opens, and the views it draws. */
export interface Source {
  readonly document: DocumentRow;
  readonly base: string;
  readonly views: readonly { readonly id: string; readonly svg?: string; readonly title?: string }[];
}

const HEADING = /<h([1-6])\b[^>]*\bdata-anchor="([^"]+)"[^>]*>([\s\S]*?)<\/h\1>/g;

/** One section of a page's HTML: what is under its heading, up to the next heading of the same or a higher level. */
export function sectionHtml(html: string, anchor: string): { readonly title: string; readonly html: string } | undefined {
  const heads = [...html.matchAll(HEADING)].map((m) => ({ level: Number(m[1]), id: m[2]!, words: m[3]!, from: m.index, to: m.index + m[0].length }));
  const i = heads.findIndex((h) => h.id === anchor);
  const at = heads[i];
  if (!at) return undefined;
  const end = heads.slice(i + 1).find((h) => h.level <= at.level)?.from ?? html.length;
  return { title: unescaped(at.words.replace(/<[^>]*>/g, '')).trim(), html: html.slice(at.to, end).trim() };
}

const unescaped = (s: string): string => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');

/** The words with every reference into their own document opened out: a box and a view link to it, a figure is its picture, and an embed inside is a link, so a page never draws a page that draws it. */
export function standingAlone(html: string, s: Source): string {
  const base = s.base.replace(/"/g, '%22');
  return html
    .replace(/<a class="v-ref" data-node="([^"]*)">([^<]*)<\/a>/g, (_, id: string, words: string) => `<a class="v-away" href="${base}#${id}">${words || id}</a>`)
    .replace(/<a class="v-go"[^>]*? href="#([^"]*)">/g, (_, to: string) => `<a class="v-away" href="${base}#${to}">`)
    .replace(/<span class="v-fig" data-view="([^"]*)"[^>]*data-caption="([^"]*)"><\/span>/g, (_, id: string, caption: string) => {
      const view = s.views.find((v) => v.id === id);
      const words = caption || view?.title || id;
      return view?.svg === undefined ? `<a class="v-away" href="${base}#${id}">${words}</a>` : `<figure class="v-figure v-fig-away">${view.svg}<figcaption><span>${words}</span></figcaption></figure>`;
    })
    .replace(/<span class="v-embed" data-embed="([^"]*)"[^>]*>([^<]*)<\/span>/g, (_, _address: string, words: string) => `<a class="v-away" href="${base}">${words}</a>`)
    .replace(/ data-anchor="[^"]*"/g, '');
}
