/**
 * A document's page of words as a copy that leaves the hub (VAN-5028
 * point 8): its HTML with every picture drawn into it, each box named, and
 * each link whole, for a PDF or a Word file. A link that goes nowhere
 * outside the hub is left as its words.
 */
import type { KeyLinks, Model, ResolvedView } from '@vantage/model';
import type { AssetSource } from './hrefs.ts';
import type { AwaySource } from './away.ts';
import { docAway, docPage } from './doc-pages.ts';
import { esc } from './svg.ts';
import { DISPLAY, FONT, LIGHT, MONO } from './tokens.ts';

type DocView = Extract<ResolvedView, { kind: 'doc' }>;

export interface PageCopyInput {
  readonly model: Model;
  /** The pages to copy, by their views; every page of the document when none is named. */
  readonly views?: readonly string[];
  readonly assets: AssetSource | undefined;
  readonly away: AwaySource | undefined;
  readonly keys?: KeyLinks | undefined;
  /** The hub's own address, before a link to another of its pages. */
  readonly hub: string;
  /** A picture of the document as SVG; none when it draws none. */
  readonly figure: (view: string) => string | undefined;
}

/** The copy's body, or none when the document has no page of words. */
export function pageCopy(c: PageCopyInput): string | undefined {
  const views = c.model.views.filter((v): v is DocView => v.kind === 'doc' && (c.views === undefined || c.views.includes(v.id)));
  const pages = views.flatMap((v) => {
    const page = docPage(v, c.assets, true, c.away ? docAway(c.away, 'light', v.file) : undefined, c.keys);
    return page ? [{ v, page }] : [];
  });
  if (!pages.length) return undefined;
  const here = new Set(pages.map(({ v }) => v.id));
  return pages
    .map(({ v, page }) => {
      const body = page.html
        .replace(/<span class="v-fig" data-view="([^"]*)"[^>]*data-caption="([^"]*)"><\/span>/g, (_, id: string, caption: string) => {
          const svg = c.figure(id);
          return svg === undefined ? `<em>${caption || id}</em>` : `<figure>${svg}${caption ? `<figcaption>${caption}</figcaption>` : ''}</figure>`;
        })
        .replace(/<a class="v-ref" data-node="([^"]*)">([^<]*)<\/a>/g, (_, id: string, words: string) => words || esc(c.model.nodes.get(id)?.name ?? id))
        .replace(/ data-anchor="/g, ' id="')
        .replace(/ href="(#[^"]*|\/[^"]*)"/g, (_, to: string) => {
          if (to.startsWith('/')) return ` href="${esc(c.hub)}${to}"`;
          const [view = '', part] = to.slice(1).split('/');
          return part && here.has(decodeURIComponent(view)) ? ` href="#${decodeURIComponent(part)}"` : '';
        });
      // A page that opens with no heading of its own takes its view's title.
      return /^\s*<h1/.test(body) || !v.title ? body : `<h1>${esc(v.title)}</h1>${body}`;
    })
    .join('');
}

/** The copy as a page to print: letter paper, dark words on white, and no picture or row cut across two sheets. */
export function printPage(title: string, body: string): string {
  const css = `@page{size:letter;margin:20mm 18mm}
body{margin:0;color:${LIGHT.ink};font:10.5pt/1.55 ${FONT}}
h1,h2,h3,h4{break-after:avoid;line-height:1.25;margin:1.4em 0 .5em}
h1{font:400 24pt/1.15 ${DISPLAY};margin-top:0}
h2{font-size:15pt}h3{font-size:12pt}h4{font-size:10.5pt}
p,ul,ol,blockquote,pre{margin:.6em 0}
a{color:inherit;text-decoration:underline}
blockquote{margin-left:0;padding-left:1em;border-left:2px solid ${LIGHT.line}}
pre,code{font-family:${MONO};font-size:9pt}
pre{white-space:pre-wrap;break-inside:avoid;padding:.8em 1em;border:1px solid ${LIGHT.line}}
table{border-collapse:collapse;width:100%;margin:.8em 0;font-size:9.5pt}
th,td{border:1px solid ${LIGHT.line};padding:.4em .6em;text-align:left;vertical-align:top}
thead{display:table-header-group}tr,figure,img{break-inside:avoid}
figure{margin:1em 0;text-align:center}figure svg,img{max-width:100%;max-height:220mm;height:auto}
figcaption{color:${LIGHT.muted};font-size:9pt;margin-top:.4em}`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${css}</style></head><body>${body}</body></html>`;
}
