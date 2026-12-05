/**
 * A link or an embed outside the bundle: a relative address the site does
 * not carry, any mention of the hub, or a picture, frame, or script drawn
 * from another site. A link a reader follows to another site is fine.
 */
import type { Check, Finding } from '../check.ts';
import { pageBundle, textOf } from '../check.ts';

const EMBEDS = new Set(['img', 'iframe', 'script', 'embed', 'object', 'source', 'video', 'audio', 'link']);
const ATTR = /<([a-z]+)\b[^>]*?\s(href|src)="([^"]*)"/gi;

/** Where a file is served: `index.html` at its folder, any other page without `.html`. */
export function servedAt(path: string): string {
  if (path === 'index.html') return '/';
  if (path.endsWith('/index.html')) return `/${path.slice(0, -'index.html'.length)}`;
  if (path.endsWith('.html')) return `/${path.slice(0, -'.html'.length)}`;
  return `/${path}`;
}

export const outsideCheck: Check = {
  id: 'outside',
  description: 'A link or embed that leaves the bundle: a page the site lacks, the hub, or a picture drawn from elsewhere',
  async run(files, ctx) {
    const site = new URL(ctx.site.replace(/\/*$/, '/'));
    const hub = ctx.hub ? new URL(ctx.hub).origin : undefined;
    const served = new Set(files.flatMap((f) => [servedAt(f.filename), `/${f.filename}`]));
    const out: Finding[] = [];
    for (const f of files) {
      const text = textOf(f);
      if (text === undefined || f.filename === '_headers') continue;
      if (hub && text.includes(hub)) out.push({ check: 'outside', path: f.filename, message: `names the hub (${hub})` });
      if (!f.contentType.startsWith('text/html')) continue;
      const bundle = pageBundle(text);
      const html = bundle === undefined ? text : `${text}${bundle.replace(/\\"/g, '"').replace(/\\\//g, '/')}`;
      const base = new URL(servedAt(f.filename), site);
      for (const [, tag, , ref] of html.matchAll(ATTR)) {
        if (!ref || ref.startsWith('#') || /^(data|blob|mailto|tel):/i.test(ref)) continue;
        const url = new URL(ref, base);
        if (url.origin !== site.origin) {
          if (EMBEDS.has(tag!.toLowerCase())) out.push({ check: 'outside', path: f.filename, message: `draws ${ref} from another site` });
          continue;
        }
        const path = decodeURIComponent(url.pathname);
        if (!served.has(path) && !served.has(`${path.replace(/\/$/, '')}/`)) out.push({ check: 'outside', path: f.filename, message: `links to ${ref}, which the site does not carry` });
      }
    }
    return out;
  },
};
