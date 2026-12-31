/**
 * A link or an embed outside the bundle: a relative address the site does
 * not carry, any mention of the hub, or a picture, frame, or script drawn
 * from another site. A link a reader follows to another site is fine. The
 * site's texts for agents are held to the same: each `.md`, and `llms.txt`.
 */
import type { Check, Finding } from '../check.ts';
import { pageBundle, textOf } from '../check.ts';

const EMBEDS = new Set(['img', 'iframe', 'script', 'embed', 'object', 'source', 'video', 'audio', 'link']);
const ATTR = /<([a-z]+)\b[^>]*?\s(href|src)="([^"]*)"/gi;

const FENCE = /^( *(?:> ?)*)(`{3,})([^`\n]*)\n([\s\S]*?)^\1\2 *$/gm;
const MD_LINK = /(?<!\\)(!?)\[(?:[^\[\]\\]|\\.|\[[^\]]*\])*\]\(([^()\s]+)\)/g;

/** The addresses a text links to or draws: none in an example of code, and each one in a picture's own words. */
function textRefs(markdown: string): { readonly ref: string; readonly drawn: boolean }[] {
  const words = markdown.replace(FENCE, (_, _by, _marks, opens: string, body: string) => (opens === 'yaml picture' ? body : '')).replace(/(?<![`\\])(`+)(?!`)[^\n]*?(?<!`)\1(?!`)/g, '');
  return [
    ...[...words.matchAll(MD_LINK)].map(([, mark, ref]) => ({ ref: ref!, drawn: mark === '!' })),
    ...[...words.matchAll(/^[ -]*url: "?([^\s"]+)"?$/gm)].map(([, ref]) => ({ ref: ref!, drawn: false })),
  ];
}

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
      const base = new URL(servedAt(f.filename), site);
      const judge = (ref: string, drawn: boolean): void => {
        if (!ref || ref.startsWith('#') || /^(data|blob|mailto|tel):/i.test(ref)) return;
        const url = new URL(ref, base);
        if (url.origin !== site.origin) {
          if (drawn) out.push({ check: 'outside', path: f.filename, message: `draws ${ref} from another site` });
          return;
        }
        const path = decodeURIComponent(url.pathname);
        if (!served.has(path) && !served.has(`${path.replace(/\/$/, '')}/`)) out.push({ check: 'outside', path: f.filename, message: `links to ${ref}, which the site does not carry` });
      };
      if (f.contentType.startsWith('text/markdown') || f.filename === 'llms.txt') for (const r of textRefs(text)) judge(r.ref, r.drawn);
      if (!f.contentType.startsWith('text/html')) continue;
      const bundle = pageBundle(text);
      const html = bundle === undefined ? text : `${text}${bundle.replace(/\\"/g, '"').replace(/\\\//g, '/')}`;
      for (const [, tag, , ref] of html.matchAll(ATTR)) judge(ref!, EMBEDS.has(tag!.toLowerCase()));
    }
    return out;
  },
};
