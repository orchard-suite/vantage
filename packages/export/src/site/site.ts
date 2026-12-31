/**
 * A bundle as a static site (VAN-3089): every file a host serves, built
 * from documents already drawn and already narrowed for the public. The
 * site has a home that lists its workspaces, a home for each workspace
 * with its documents in their folders, a page for each document that the
 * read-only viewer shows, the same page as text at its address with `.md`,
 * an index of those texts for agents (`llms.txt`), one search index the
 * browser searches, a sitemap, and a not-found page. The viewer and the
 * layout engine sit under a path named by their own hash, so a host keeps them forever;
 * every other file revalidates.
 *
 * A document's page is `<workspace>/<document>.html`, served without its
 * extension, so a link to another document of the workspace, written
 * relative, opens its page.
 */
import { createHash } from 'node:crypto';
import { FAVICON, VIEWPORT, plainText, SITE_TEXT_LIMIT, tokenCss, type SiteEntry, type SiteIndex } from '@vantage/render';
import { documentText, indexLines, siteIndexText, textAddress, type TextDocument } from './agent-text.ts';
import { telemetryScript, type SiteTelemetry } from './telemetry.ts';

export interface SiteWorkspace {
  readonly slug: string;
  readonly name: string;
  /** Where it sits on the site: "" makes its home the front page; by default its slug. */
  readonly path?: string | undefined;
}

export interface SiteDocument {
  readonly workspace: string;
  readonly slug: string;
  readonly title: string;
  readonly description?: string | undefined;
  /** The folders it sits in, by name from the top; none at the top of its workspace. */
  readonly folder: readonly string[];
  /**
   * What the viewer shows: the bundle the hub draws, narrowed for the
   * public. Its `words` are what its pictures and decks say, for the text
   * alone; one drawn before sites carried text has none, and ships no text.
   */
  readonly bundle: Readonly<Record<string, unknown>> & TextDocument['bundle'];
}

export interface SiteInput {
  readonly name: string;
  readonly description?: string | undefined;
  /** Where the site is served; the sitemap names each page by it. */
  readonly url: string;
  readonly workspaces: readonly SiteWorkspace[];
  readonly documents: readonly SiteDocument[];
  /** The read-only viewer and the layout engine it starts, as built. */
  readonly viewer: string;
  readonly engine: string;
  readonly telemetry?: SiteTelemetry | undefined;
}

export interface SiteFile {
  /** Where the host serves it, with no leading slash. */
  readonly path: string;
  readonly contentType: string;
  readonly bytes: Uint8Array;
}

const HTML = 'text/html; charset=utf-8';
const MARKDOWN = 'text/markdown; charset=utf-8';
/** The index of the site's texts, at its root. */
const AGENT_INDEX = 'llms.txt';
/** Stands for the site's own top while a link is worked out. */
const ROOT = 'https://site.invalid/';
const IMMUTABLE = 'public, max-age=31536000, immutable';

/** Names the site's own files take at the top; no document on the front page may take one. */
const RESERVED = new Set(['_v', '_headers', 'index', '404', 'search', 'sitemap', 'robots']);

/** The headers each path is served with, in the `_headers` form static hosts read. Every other file takes the host's default, which revalidates. */
export const SITE_HEADERS = `/*\n  X-Content-Type-Options: nosniff\n  Referrer-Policy: strict-origin-when-cross-origin\n/_v/*\n  Cache-Control: ${IMMUTABLE}\n`;

/** A link to a hub address: `/w/<workspace>`, `/w/<workspace>/<document>`, or deeper, with any fragment. */
const HUB_LINK = /<a\b([^>]*?)\shref="\/w\/([^"#?/]+)(?:\/([^"#?/]+))?(?:\/[^"#?]*)?(?:\?[^"#]*)?(#[^"]*)?"([^>]*)>([\s\S]*?)<\/a>/g;

/** Every string in a drawn bundle with its hub links turned to the site's own pages, or to text where the site has none. */
function siteLinks(value: unknown, to: (workspace: string, doc: string | undefined) => string | undefined): unknown {
  if (typeof value === 'string') return value.includes('href="/w/') ? value.replace(HUB_LINK, (_m, pre: string, ws: string, doc: string | undefined, hash: string | undefined, post: string, inner: string) => {
    const href = to(decodeURIComponent(ws), doc === undefined ? undefined : decodeURIComponent(doc));
    return href === undefined ? inner : `<a${pre} href="${href}${hash ?? ''}"${post}>${inner}</a>`;
  }) : value;
  if (Array.isArray(value)) return value.map((v) => siteLinks(v, to));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, siteLinks(v, to)]));
  return value;
}

export function buildSite(input: SiteInput): SiteFile[] {
  const enc = new TextEncoder();
  const files: SiteFile[] = [];
  const add = (path: string, contentType: string, text: string): void => void files.push({ path, contentType, bytes: enc.encode(text) });
  const hash = createHash('sha256').update(input.viewer).update('\0').update(input.engine).digest('hex').slice(0, 16);
  const assets = `_v/${hash}`;
  add(`${assets}/site.js`, 'text/javascript; charset=utf-8', input.viewer);
  add(`${assets}/engine.js`, 'text/javascript; charset=utf-8', input.engine);
  const telemetry = input.telemetry ? `<script>${telemetryScript(input.telemetry)}</script>` : '';
  const page = (o: { title: string; up: string; body: string; script?: string }): string =>
    `<!doctype html><html lang="en"><head><meta charset="utf-8">${VIEWPORT}<title>${esc(o.title)}</title>${FAVICON}<style>${tokenCss('system')}${HOME_CSS}</style>${telemetry}</head><body>${o.body}${o.script ?? `<script src="${o.up}${assets}/site.js"></script>`}</body></html>`;

  const known = new Set(input.workspaces.map((w) => w.slug));
  const docs = input.documents.filter((d) => known.has(d.workspace));
  const spaces = input.workspaces.filter((w) => docs.some((d) => d.workspace === w.slug));
  const site = { name: input.name, search: 'search.json' };
  // Where each workspace sits: its folder on disk, its address relative to the top, and the way back up from it.
  const pathOf = (w: SiteWorkspace): string => w.path ?? w.slug;
  const dirOf = (w: SiteWorkspace): string => (pathOf(w) ? `${pathOf(w)}/` : '');
  const urlOf = (w: SiteWorkspace): string => (pathOf(w) ? `${enc_(pathOf(w))}/` : '');
  const upOf = (w: SiteWorkspace): string => (pathOf(w) ? '../' : '');
  const front = spaces.find((w) => pathOf(w) === '');
  const paths = spaces.map(pathOf);
  if (new Set(paths).size < paths.length) throw new Error('two workspaces share a path on the site');
  for (const d of docs.filter((x) => front && x.workspace === front.slug)) {
    if (RESERVED.has(d.slug) || paths.includes(d.slug)) throw new Error(`${d.workspace}/${d.slug} is on the front page, where ${d.slug} names something else; give it another slug`);
  }
  const spaceOf = (slug: string): SiteWorkspace => spaces.find((w) => w.slug === slug)!;

  // What an address on the site opens: a document with a text, or a home.
  const texts = new Map(docs.filter((d) => d.bundle.words).map((d) => [`/${urlOf(spaceOf(d.workspace))}${enc_(d.slug)}`, d]));
  const homes = new Set(['/', ...spaces.map((w) => `/${urlOf(w)}`)]);

  const list = (from: string, ws: readonly SiteWorkspace[]): string =>
    `<ul class="s-list">${ws
      .map((w) => {
        const n = docs.filter((d) => d.workspace === w.slug).length;
        return `<li><a href="${from}${urlOf(w)}">${esc(w.name)}</a><span class="s-meta">${n} ${n === 1 ? 'document' : 'documents'}</span></li>`;
      })
      .join('')}</ul>`;
  const others = spaces.filter((w) => w !== front);
  add('index.html', HTML, page({
    title: input.name,
    up: '',
    body: `<main class="s-home"><h1>${esc(input.name)}</h1>${input.description ? `<p class="s-lead">${esc(input.description)}</p>` : ''}${searchBox(input.name, '', site.search)}${front ? `${tree(docs.filter((d) => d.workspace === front.slug), '')}${others.length ? `<h2 class="s-more">More</h2>${list('', others)}` : ''}` : list('', spaces)}</main>`,
  }));

  for (const w of spaces) {
    const mine = docs.filter((d) => d.workspace === w.slug);
    const up = upOf(w);
    if (w !== front) {
      add(`${dirOf(w)}index.html`, HTML, page({
        title: `${w.name} · ${input.name}`,
        up,
        body: `<main class="s-home"><nav class="s-crumbs"><a href="${up}">${esc(input.name)}</a></nav><h1>${esc(w.name)}</h1>${searchBox(input.name, up, site.search)}${tree(mine, '')}</main>`,
      }));
    }
    // From a page of this workspace: the site's own page for a hub address it carries.
    const to = (ws: string, doc: string | undefined): string | undefined => {
      const t = spaces.find((x) => x.slug === ws);
      if (!t) return undefined;
      if (doc === undefined) return `${up}${urlOf(t)}` || './';
      return docs.some((d) => d.workspace === ws && d.slug === doc) ? `${up}${urlOf(t)}${enc_(doc)}` : undefined;
    };
    const here = new URL(urlOf(w), ROOT);
    /** From a text of this workspace: the text of what an address on its page opens, or nothing where the site has none. */
    const toText = (d: SiteDocument) => (href: string): string | undefined => {
      if (href.startsWith('#')) return textAddress('', d, href) || undefined;
      if (/^[a-z][a-z0-9+.-]*:/i.test(href)) return href;
      const at = new URL(href, here);
      if (at.origin !== here.origin) return href;
      if (homes.has(at.pathname)) return `${up}${AGENT_INDEX}`;
      const theirs = texts.get(at.pathname);
      const near = at.pathname.startsWith(here.pathname) ? at.pathname.slice(here.pathname.length) : `${up}${at.pathname.slice(1)}`;
      return theirs && textAddress(`${near}.md`, theirs, at.hash);
    };
    for (const d of mine) {
      const { words, ...drawn } = siteLinks(d.bundle, to) as SiteDocument['bundle'];
      const text = words ? `<link rel="alternate" type="text/markdown" href="${attr(enc_(d.slug))}.md">` : '';
      if (words) add(`${dirOf(w)}${d.slug}.md`, MARKDOWN, documentText({ title: d.title, description: d.description, bundle: { ...drawn, words } }, toText(d), (html) => siteLinks(html, to) as string));
      const bundle = { ...drawn, site: { name: input.name, home: up || './', search: `${up}${site.search}`, workspace: { name: w === front ? input.name : w.name, url: './' } } };
      const json = JSON.stringify(bundle).replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
      add(`${dirOf(w)}${d.slug}.html`, HTML, `<!doctype html><html lang="en"><head><meta charset="utf-8">${VIEWPORT}<title>${esc(d.title)} · ${esc(input.name)}</title>${d.description ? `<meta name="description" content="${attr(d.description)}">` : ''}${text}${FAVICON}${telemetry}</head><body><div id="vantage"></div><script>window.__VANTAGE__=${json};</script><script src="${up}${assets}/site.js"></script></body></html>`);
    }
  }

  const index: SiteIndex = { entries: docs.flatMap((d) => entriesOf(d, spaceOf(d.workspace), urlOf(spaceOf(d.workspace)), front?.slug === d.workspace ? input.name : undefined)) };
  add(site.search, 'application/json', JSON.stringify(index));

  const base = input.url.replace(/\/+$/, '');
  if (texts.size) {
    const groups = spaces.map((w) => ({ name: w.name, lines: docs.filter((d) => d.workspace === w.slug && d.bundle.words).sort(byPlace).flatMap((d) => indexLines(d, `${base}/${urlOf(w)}${enc_(d.slug)}.md`)) }));
    add(AGENT_INDEX, 'text/plain; charset=utf-8', siteIndexText(input, groups.filter((g) => g.lines.length)));
  }
  const urls = ['', ...others.map(urlOf), ...docs.map((d) => `${urlOf(spaceOf(d.workspace))}${enc_(d.slug)}`)];
  add('sitemap.xml', 'application/xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${esc(`${base}/${u}`)}</loc></url>`).join('\n')}\n</urlset>\n`);
  add('robots.txt', 'text/plain; charset=utf-8', `User-agent: *\nAllow: /\nSitemap: ${base}/sitemap.xml\n`);
  add('404.html', HTML, page({ title: `Not here · ${input.name}`, up: '/', body: `<main class="s-home"><h1>This page is not here</h1><p class="s-lead">It may have moved, or it is no longer shared.</p><p><a href="/">${esc(input.name)}</a></p></main>`, script: '' }));
  add('_headers', 'text/plain; charset=utf-8', SITE_HEADERS);
  return files;
}

/** The order a home lists documents in: by folder, then by name. */
const byPlace = (a: SiteDocument, b: SiteDocument): number => a.folder.join('/').localeCompare(b.folder.join('/')) || a.title.localeCompare(b.title);

/** One entry for each view a reader picks, with the words it holds. */
function entriesOf(d: SiteDocument, w: SiteWorkspace, at: string, frontName: string | undefined): SiteEntry[] {
  return d.bundle.views
    .filter((v) => !v.hidden)
    .map((v) => ({
      title: v.title,
      under: `${frontName ?? w.name} / ${d.title}`,
      href: `${at}${enc_(d.slug)}#${encodeURIComponent(v.id)}`,
      text: (v.doc ? plainText(v.doc.html) : (v.boxes ?? []).map((b) => b.name).join(' ')).slice(0, SITE_TEXT_LIMIT),
    }));
}

/** A workspace's documents in their folders, folders first, each by name. */
function tree(docs: readonly SiteDocument[], at: string): string {
  interface Node { readonly folders: Map<string, Node>; readonly docs: SiteDocument[] }
  const root: Node = { folders: new Map(), docs: [] };
  for (const d of docs) {
    let at = root;
    for (const name of d.folder) {
      let next = at.folders.get(name);
      if (!next) at.folders.set(name, (next = { folders: new Map(), docs: [] }));
      at = next;
    }
    at.docs.push(d);
  }
  const draw = (n: Node): string => {
    const folders = [...n.folders.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, sub]) => `<li class="s-folder"><details open><summary>${esc(name)}</summary>${draw(sub)}</details></li>`);
    const items = [...n.docs].sort((a, b) => a.title.localeCompare(b.title)).map((d) => `<li><a href="${at}${enc_(d.slug)}">${esc(d.title)}</a>${d.description ? `<p>${esc(d.description)}</p>` : ''}</li>`);
    return `<ul class="s-list">${folders.join('')}${items.join('')}</ul>`;
  };
  return draw(root);
}

/** The search box of a home page; the site's viewer fills its results. */
function searchBox(name: string, up: string, search: string): string {
  return `<div class="s-search" data-home="${attr(up || './')}" data-index="${attr(`${up}${search}`)}" data-name="${attr(name)}"><input type="search" placeholder="Find in ${attr(name)}" aria-label="Find in ${attr(name)}"><div class="s-hits" hidden></div></div>`;
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function attr(s: string): string {
  return esc(s).replace(/"/g, '&quot;');
}

function enc_(slug: string): string {
  return encodeURIComponent(slug);
}

const HOME_CSS = `*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 var(--font-ui,system-ui,sans-serif)}
a{color:var(--accent-ink,var(--accent))}
.s-home{max-width:760px;margin:0 auto;padding:48px 20px 64px}
.s-home h1{font-size:28px;line-height:1.2;margin:8px 0 8px}
.s-lead{color:var(--muted);margin:0 0 24px}
.s-crumbs{font-size:13px}
.s-list{list-style:none;margin:0;padding:0}
.s-list .s-list{padding-left:18px}
.s-list li{padding:8px 0;border-bottom:1px solid var(--line)}
.s-list li p{margin:2px 0 0;color:var(--muted);font-size:14px}
.s-folder{border-bottom:none!important}
.s-folder summary{cursor:pointer;font-weight:600}
.s-meta{margin-left:10px;color:var(--muted);font-size:13px}
.s-more{font-size:18px;margin:32px 0 8px}
.s-search{position:relative;margin:0 0 24px}
.s-search input{width:100%;height:38px;padding:0 12px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--sunken);color:var(--ink);font:inherit}
.s-search input:focus{outline:none;border-color:var(--accent);background:var(--raise)}
.s-hits{margin-top:6px;border:1px solid var(--line);border-radius:var(--r-m);background:var(--raise);padding:4px}
.s-hits[hidden]{display:none}
.s-hits a{display:block;padding:6px 10px;border-radius:var(--r-s);text-decoration:none;color:var(--ink)}
.s-hits a:hover,.s-hits a:focus-visible{background:var(--sunken)}
.s-hits span{display:block;color:var(--muted);font-size:13px}
.s-hits p{margin:6px 10px;color:var(--muted)}`;
