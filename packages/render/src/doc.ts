/**
 * A doc view's Markdown as the page a reader sees, and what the page points
 * at. A page never copies the model: it names a box (`[[orders-api]]` or
 * `[text](node:orders-api)`), links or embeds a view (`[text](view:requests)`,
 * `![caption](view:requests)`), links a heading of any doc view
 * (`[text](view:rules#R-0019)`), and cites a decision record
 * (`[[decision:SHOP-2001]]` or `[text](decision:SHOP-2001)`), which a hub
 * turns into a link to the record, and names a glossary term
 * (`[[term:Cost Plus]]`, `[[term:cost-plus|our price]]`, or
 * `[text](term:cost-plus)`), which a hub links to the nearest definition
 * with the definition on hover (VAN-3099). Any of the first three may name another
 * document of the workspace with its slug in front (`[[map>catalog]]`,
 * `view:map>seam`), drawn from what `away` answers (VAN-3040). The viewer fills each of those in from the
 * model on the page. A key written bare (`VAN-12`, `SHOP-2001`) links to
 * its thing through `links`, when the page is drawn for one reader, and
 * stays plain text where it names nothing that reader may open; drawn for
 * every reader, it is marked for the hub to link (VAN-0005). It embeds any thing of the
 * hub by its address (`![caption](embed:SW-12)`, VAN-3047), which the hub draws for each
 * reader as they read. A picture is a web address or a file attached to the
 * document (`![caption](assets/screen.png)`), drawn from what `files` answers
 * for its path; a path that leaves the document's folder draws nothing.
 *
 * Raw HTML in the Markdown is shown as text, never run. Runs in a browser
 * too: it imports only what a browser can load.
 */
import MarkdownIt from 'markdown-it';
import cjkFriendly from 'markdown-it-cjk-friendly';
import type Token from 'markdown-it/lib/token.mjs';
import { splitAway } from '@vantage/model/away';
import { termKey } from '@vantage/model/glossary';
import { asideOf, KEYS_MAX, splitKeys, type KeyLinks } from '@vantage/model/keys';
import { pagePathOf, type PagePath } from '@vantage/model/page-paths';
import { isDocumentPath, isPractice } from '@vantage/model/resolved';
import { awayHref, isFilm, readable, stillOf } from './hrefs.ts';
import { promptHtml, promptOf, type DocPrompt } from './doc-prompt.ts';
import { restrictedBlocks } from './doc-restricted.ts';
import { attachedHtml, attachedRule, linkedAt, type DocAttached } from './doc-attached.ts';
import { ansiHtml, hasAnsi, stripAnsi } from './ansi.ts';

export interface DocHeading {
  /** The heading's anchor: its `{#id}`, else a slug of its text. */
  readonly id: string;
  readonly text: string;
  readonly level: number;
}

export interface DocLink {
  readonly view: string;
  /** A box of a picture, or a heading of a doc view. */
  readonly target?: string;
  /** How the page wrote it: a heading (`#`) or a box (`/`). */
  readonly kind?: 'anchor' | 'node';
}

export interface DocPage {
  readonly html: string;
  readonly headings: readonly DocHeading[];
  /** Model nodes the page names, in order of first mention. */
  readonly nodes: readonly string[];
  /** Views the page embeds as figures. */
  readonly figures: readonly string[];
  /** Views and headings the page links. */
  readonly links: readonly DocLink[];
  /** Decision records the page cites, as written, in order of first mention. */
  readonly decisions: readonly string[];
  /** Item keys the page names (`[[item:VAN-12]]`); a hub fills in their state for each reader. */
  readonly items: readonly string[];
  /** Text shaped like a key, written bare in the prose (VAN-0005), in order of first mention; a hub links the ones that name a thing. */
  readonly keys: readonly string[];
  /** Glossary terms the page names, as their keys (`term:cost-plus`), in order of first mention (VAN-3099). */
  readonly terms: readonly string[];
  /** Files attached to the document the page embeds, as paths inside its folder, in order of first mention. */
  readonly files: readonly string[];
  /** Picture paths the page writes that leave the document's folder or are not paths, as written. */
  readonly refused: readonly string[];
  /** The prompts for Sprout the page holds, in order. */
  readonly prompts: readonly DocPrompt[];
  /** The page cut at its headings: what each part names and says, for the checks that read a page's coverage. */
  readonly sections: readonly DocSection[];
  /** What the page names in other documents of its workspace, in order of first mention. */
  readonly away: readonly AwayMention[];
  /** The things of the hub the page embeds, by address as written, in order of first mention (VAN-3047). */
  readonly embeds: readonly string[];
  /** The links the page writes as the path of a page file (`projects/plan.md`), in order of first mention; a hub says which page each leads to. */
  readonly paths: readonly PagePath[];
}

/** A reference into another document of the workspace (VAN-3040): a box it names, a view or heading it links, or a view it embeds. */
export interface AwayMention {
  readonly document: string;
  readonly kind: 'box' | 'link' | 'figure';
  /** The box, or the view. */
  readonly id: string;
  /** A link's box or heading in the view. */
  readonly target?: string;
  readonly targetKind?: 'anchor' | 'node';
}

/** What a page draws its references into other documents from; undefined answers mean the thing is not there. */
export interface DocAway {
  box(document: string, id: string): { readonly name: string; readonly description?: string; readonly href: string } | undefined;
  /** A link's address, when its view (and its box or heading) is there. */
  link(document: string, link: DocLink): string | undefined;
  /** An embedded view's picture as SVG. */
  figure(document: string, id: string): string | undefined;
  /** Where a link to a page file leads: its address, or a view of this document; null when no page is at that path, and undefined when nothing says. */
  page?(to: PagePath): string | DocLink | null | undefined;
}

/** One heading and the prose under it, up to the next heading of any level; the part before the first heading has the id `''`. */
export interface DocSection {
  readonly id: string;
  readonly heading: string;
  /** Boxes the section names, in order of first mention. */
  readonly nodes: readonly string[];
  /** Views the section embeds or links. */
  readonly views: readonly string[];
  /** Its prose as plain text: no code, no link targets. */
  readonly text: string;
  readonly words: number;
  /** What it names outside its document, its heading included, each once: `item:SHOP-12`, `decision:SHOP-2001`, `term:cost plus`, or a web or mail address. */
  readonly names: readonly string[];
}

/** What a page's attached pictures are drawn from: a path inside the document's folder to an href, or undefined when there is no such picture. */
export type DocFiles = (path: string) => string | undefined;

interface Env {
  readonly viewId: string;
  readonly headings: DocHeading[];
  readonly nodes: string[];
  readonly figures: string[];
  readonly links: DocLink[];
  readonly decisions: string[];
  readonly items: string[];
  readonly keys: string[];
  readonly terms: string[];
  /** What each key links to for the reader; undefined when the page is drawn for every reader, and a hub links it later. */
  readonly keyLinks: KeyLinks | undefined;
  readonly files: string[];
  readonly refused: string[];
  readonly prompts: DocPrompt[];
  readonly draw: DocFiles | undefined;
  /** The thing's own files, by name; a text with none draws a picture from `draw` alone. */
  readonly attached: DocAttached | undefined;
  readonly taken: Set<string>;
  readonly awayRefs: AwayMention[];
  readonly embeds: string[];
  readonly paths: PagePath[];
  /** Undefined when nothing says what the workspace holds: a reference into another document is drawn as a plain link and left for the hub to check. */
  readonly away: DocAway | undefined;
}

const ANCHOR = /\s*\{#([A-Za-z0-9][A-Za-z0-9_.:-]*)\}\s*$/;
const REF = /^\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/;

export function anchorSlug(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'section';
}

/** `view:rules#R-0019`, `view:requests/orders-api`, or `view:requests`. */
function parseViewRef(ref: string): DocLink {
  const hash = ref.indexOf('#');
  const slash = ref.indexOf('/');
  if (hash >= 0) return { view: ref.slice(0, hash), target: ref.slice(hash + 1), kind: 'anchor' };
  if (slash >= 0) return { view: ref.slice(0, slash), target: ref.slice(slash + 1), kind: 'node' };
  return { view: ref };
}

/** The viewer's route for a link: `#view` or `#view/target`. */
function routeOf(l: DocLink): string {
  return `#${encodeURIComponent(l.view)}${l.target ? `/${encodeURIComponent(l.target)}` : ''}`;
}

/** A picture path as a file of the document: `./` dropped, percent escapes read; undefined when it leaves the folder or is not a path. */
export function docFilePath(src: string): string | undefined {
  let path: string;
  try {
    path = decodeURIComponent(src);
  } catch {
    return undefined;
  }
  while (path.startsWith('./')) path = path.slice(2);
  return isDocumentPath(path) ? path : undefined;
}

/** The address an embed names (`embed:SW-12`), without its mark; undefined for any other picture. */
export function embedOf(src: string): string | undefined {
  const m = /^embed:(.+)$/i.exec(src);
  if (!m) return undefined;
  try {
    return decodeURIComponent(m[1]!).trim() || undefined;
  } catch {
    return undefined;
  }
}

function note<T>(list: T[], item: T, same: (a: T) => boolean): void {
  if (!list.some(same)) list.push(item);
}

function sameMention(a: AwayMention): (b: AwayMention) => boolean {
  return (b) => b.document === a.document && b.kind === a.kind && b.id === a.id && b.target === a.target;
}

function build(): MarkdownIt {
  const md = new MarkdownIt({ html: false, linkify: true, typographer: false });
  restrictedBlocks(md);
  // CommonMark's flanking rules leave `**文本。**后续` unclosed; this lets CJK emphasis close.
  md.use(cjkFriendly);
  // Only written addresses become links: a file name such as README.md is not a site.
  md.linkify.set({ fuzzyLink: false });
  const esc = md.utils.escapeHtml;
  const allowed = md.validateLink.bind(md);
  md.validateLink = (url) => /^(node|view|decision|item|term|embed):/i.test(url) || allowed(url);
  // Pasted terminal output: a code block draws its color codes in the theme's colors, and prose drops them.
  const fence = md.renderer.rules.fence!;
  md.renderer.rules.fence = (tokens, i, o, env: Env, self) => {
    const t = tokens[i]!;
    const prompt = promptOf(md.utils.unescapeAll(t.info), t.content);
    if (prompt) {
      env.prompts.push(prompt);
      return promptHtml(prompt);
    }
    return hasAnsi(t.content) ? `<pre><code class="v-ansi">${ansiHtml(t.content, esc)}</code></pre>\n` : fence(tokens, i, o, env, self);
  };
  const block = md.renderer.rules.code_block!;
  md.renderer.rules.code_block = (tokens, i, o, env, self) => {
    const t = tokens[i]!;
    return hasAnsi(t.content) ? `<pre><code class="v-ansi">${ansiHtml(t.content, esc)}</code></pre>\n` : block(tokens, i, o, env, self);
  };
  md.renderer.rules.text = (tokens, i) => esc(stripAnsi(tokens[i]!.content));
  const inline = md.renderer.rules.code_inline!;
  md.renderer.rules.code_inline = (tokens, i, o, env, self) => {
    const t = tokens[i]!;
    if (hasAnsi(t.content)) t.content = stripAnsi(t.content);
    return inline(tokens, i, o, env, self);
  };
  // An item a page names: the hub's viewer fills in its live state for a reader who may see it, and leaves the key plain for one who may not.
  // A key's link when the page is drawn for one reader: its address and its title, or nothing when the reader may not open it.
  const linked = (env: Env, key: string): string => {
    const hit = env.keyLinks?.get(key);
    return hit ? ` href="${esc(hit.url)}"${hit.title ? ` title="${esc(`${key} ${hit.title}`)}"` : ''}` : '';
  };
  // A discarded item's pointer, after its words: `(discarded, see SW-9)` (VAN-3109).
  const aside = (env: Env, key: string, after?: string): string => asideOf(env.keyLinks?.get(key), after);
  const item = (env: Env, key: string, text: string | undefined): string => {
    note(env.items, key, (k) => k === key);
    return `<a class="v-work-ref" data-item="${esc(key)}"${linked(env, key)}>${text === undefined ? '' : esc(`${text || key}${aside(env, key)}`)}`;
  };
  const decision = (env: Env, ref: string, text: string | undefined): string => {
    note(env.decisions, ref, (d) => d === ref);
    return `<a class="v-decision" data-decision="${esc(ref)}"${linked(env, ref)}>${text === undefined ? '' : esc(text || ref)}`;
  };
  // A term: the hub links it to the nearest definition, with the definition as its title; one that names nothing the reader may see stays words.
  const term = (env: Env, words: string, text: string | undefined): string => {
    const key = termKey(words);
    note(env.terms, key, (k) => k === key);
    const hit = env.keyLinks?.get(key);
    const link = hit ? ` href="${esc(hit.url)}"${hit.title ? ` title="${esc(hit.title)}"` : ''}` : '';
    return `<a class="v-term" data-term="${esc(key)}"${link}>${text === undefined ? '' : esc(text || words)}`;
  };
  // A bare key: a link for a reader who may open it, plain text for one who may not, and a mark the hub fills in when drawn for every reader.
  md.renderer.rules['keyref'] = (tokens, i, _o, env: Env) => {
    const key = tokens[i]!.content;
    if (!env.keyLinks) return `<a class="v-key" data-key="${esc(key)}">${esc(key)}</a>`;
    const href = linked(env, key);
    const next = tokens[i + 1];
    return href ? `<a class="v-key" data-key="${esc(key)}"${href}>${esc(`${key}${aside(env, key, next?.type === 'text' ? next.content : '')}`)}</a>` : esc(key);
  };
  // Bare keys in the prose, outside links and code: code is its own token, so only words are read.
  md.core.ruler.push('doc_keys', (state) => {
    const env = state.env as Env;
    for (const block of state.tokens) {
      if (block.type !== 'inline' || !block.children) continue;
      const kids: Token[] = [];
      let depth = 0;
      for (const k of block.children) {
        if (k.type === 'link_open') depth++;
        if (k.type === 'link_close') depth--;
        if (k.type !== 'text' || depth > 0 || env.keys.length >= KEYS_MAX) {
          kids.push(k);
          continue;
        }
        for (const piece of splitKeys(k.content)) {
          const t = new state.Token('key' in piece ? 'keyref' : 'text', '', 0);
          t.content = 'key' in piece ? piece.key : piece.text;
          if ('key' in piece) note(env.keys, piece.key, (x) => x === piece.key);
          kids.push(t);
        }
      }
      block.children = kids;
    }
  });

  // `[[node]]` and `[[node|words]]`: a box named in the prose.
  md.inline.ruler.before('link', 'noderef', (state, silent) => {
    if (state.src.charCodeAt(state.pos) !== 0x5b || state.src.charCodeAt(state.pos + 1) !== 0x5b) return false;
    const m = REF.exec(state.src.slice(state.pos));
    if (!m) return false;
    if (!silent) {
      const t = state.push('noderef', 'a', 0);
      t.meta = { node: m[1]!.trim(), text: m[2]?.trim() ?? '' };
    }
    state.pos += m[0].length;
    return true;
  });
  md.renderer.rules['noderef'] = (tokens, i, _o, env: Env) => {
    const { node, text } = tokens[i]!.meta as { node: string; text: string };
    if (/^decision:/i.test(node)) return `${decision(env, node.slice(9).trim(), text)}</a>`;
    if (/^item:/i.test(node)) return `${item(env, node.slice(5).trim(), text)}</a>`;
    if (/^term:/i.test(node)) return `${term(env, node.slice(5).trim(), text)}</a>`;
    const away = splitAway(node);
    if (away) return `${awayBox(env, away.document, away.ref, text)}</a>`;
    note(env.nodes, node, (n) => n === node);
    return `<a class="v-ref" data-node="${esc(node)}">${esc(text)}</a>`;
  };
  // A box of another document: its name and description, opening that document on a picture that draws it. One that is not there reads as broken.
  const awayBox = (env: Env, document: string, id: string, text: string | undefined): string => {
    const m: AwayMention = { document, kind: 'box', id };
    note(env.awayRefs, m, sameMention(m));
    const words = (fallback: string): string => (text === undefined ? '' : esc(text || fallback));
    if (!env.away) return `<a class="v-away" data-document="${esc(document)}" data-box="${esc(id)}" href="${esc(awayHref(document))}">${words(id)}`;
    const box = env.away.box(document, id);
    if (!box) return `<a class="v-away-broken" data-document="${esc(document)}" title="${esc(`${document} has no box ${id}`)}">${words(id)}`;
    return `<a class="v-away" data-document="${esc(document)}" data-box="${esc(id)}" href="${esc(box.href)}"${box.description ? ` title="${esc(box.description)}"` : ''}>${words(box.name)}`;
  };
  const awayLink = (env: Env, document: string, l: DocLink): string => {
    const m: AwayMention = { document, kind: 'link', id: l.view, ...(l.target !== undefined ? { target: l.target } : {}), ...(l.kind !== undefined ? { targetKind: l.kind } : {}) };
    note(env.awayRefs, m, sameMention(m));
    const href = env.away ? env.away.link(document, l) : awayHref(document, l.view, l.target);
    return href === undefined ? `<a class="v-away-broken" data-document="${esc(document)}" title="${esc(`${document} has no ${l.view}${l.target ? ` ${l.target}` : ''}`)}">` : `<a class="v-away" data-document="${esc(document)}" href="${esc(href)}">`;
  };

  const go = (l: DocLink): string => `<a class="v-go" data-view="${esc(l.view)}"${l.target ? ` data-target="${esc(l.target)}"` : ''} href="${esc(routeOf(l))}">`;

  attachedRule(md);

  // Headings take their anchor from `{#id}`, else from their words.
  md.core.ruler.push('doc_headings', (state) => {
    const env = state.env as Env;
    state.tokens.forEach((open, i) => {
      if (open.type !== 'heading_open') return;
      const inline = state.tokens[i + 1];
      const kids = inline?.children ?? [];
      const last = kids[kids.length - 1];
      let id: string | undefined;
      if (last?.type === 'text') {
        const m = ANCHOR.exec(last.content);
        if (m) {
          id = m[1]!;
          last.content = last.content.slice(0, m.index);
        }
      }
      const text = kids.filter((k) => k.type === 'text' || k.type === 'code_inline' || k.type === 'keyref').map((k) => k.content).join('').trim();
      let anchor = id ?? anchorSlug(text);
      for (let n = 2; env.taken.has(anchor); n++) anchor = `${id ?? anchorSlug(text)}-${n}`;
      env.taken.add(anchor);
      open.attrSet('data-anchor', anchor);
      env.headings.push({ id: anchor, text, level: Number(open.tag.slice(1)) });
    });
  });

  md.renderer.rules['link_close'] = (tokens, i) => `${esc((tokens[i]!.meta as { aside?: string } | null)?.aside ?? '')}</a>`;
  const linkOpen = md.renderer.rules['link_open'] ?? ((tokens, i, o, _e, self) => self.renderToken(tokens, i, o));
  md.renderer.rules['link_open'] = (tokens, i, o, env: Env, self) => {
    const t = tokens[i]!;
    const href = t.attrGet('href') ?? '';
    if (/^decision:/i.test(href)) return decision(env, decodeURIComponent(href.slice(9)).trim(), undefined);
    if (/^item:/i.test(href)) {
      const key = decodeURIComponent(href.slice(5)).trim();
      // The link's words come between; its close carries the pointer of a discarded item.
      const close = tokens.slice(i + 1).find((k) => k.type === 'link_close' && k.level === t.level);
      if (close) close.meta = { aside: aside(env, key) };
      return item(env, key, undefined);
    }
    if (/^term:/i.test(href)) return term(env, decodeURIComponent(href.slice(5)).trim(), undefined);
    if (/^node:/i.test(href)) {
      const node = decodeURIComponent(href.slice(5));
      const away = splitAway(node);
      if (away) return awayBox(env, away.document, away.ref, undefined);
      note(env.nodes, node, (n) => n === node);
      return `<a class="v-ref" data-node="${esc(node)}">`;
    }
    const awayTo = /^view:/i.test(href) ? splitAway(decodeURIComponent(href.slice(5))) : undefined;
    if (awayTo) return awayLink(env, awayTo.document, parseViewRef(awayTo.ref));
    if (/^view:/i.test(href) || href.startsWith('#')) {
      const l = href.startsWith('#') ? ({ view: env.viewId, target: decodeURIComponent(href.slice(1)), kind: 'anchor' } as const) : parseViewRef(decodeURIComponent(href.slice(5)));
      note(env.links, l, (a) => a.view === l.view && a.target === l.target);
      return go(l);
    }
    const file = pagePathOf(href);
    if (file) {
      note(env.paths, file, (p) => p.path === file.path && p.heading === file.heading);
      const to = env.away?.page?.(file);
      if (to === null) return `<a class="v-away-broken" title="${esc(`no page is at ${file.path}`)}">`;
      if (typeof to === 'string') return `<a class="v-away" href="${esc(to)}">`;
      if (to) return go(to);
    }
    // A page in the hub draws where it goes beside it (VANW-7790); a copy that leaves the hub shows it plain.
    t.attrJoin('class', 'v-link');
    t.attrSet('target', '_blank');
    t.attrSet('rel', 'noopener noreferrer');
    return linkOpen(tokens, i, o, env, self);
  };

  // `![caption](view:id)` embeds a view; any other picture is a web address or a file attached to the document.
  md.renderer.rules['image'] = (tokens, i, _o, env: Env, self) => {
    const t = tokens[i]!;
    const src = t.attrGet('src') ?? '';
    const alt = self.renderInlineAsText(t.children ?? [], md.options, env);
    const awayFig = /^view:/i.test(src) ? splitAway(decodeURIComponent(src.slice(5))) : undefined;
    if (awayFig) {
      const id = parseViewRef(awayFig.ref).view;
      const m: AwayMention = { document: awayFig.document, kind: 'figure', id };
      note(env.awayRefs, m, sameMention(m));
      const svg = env.away?.figure(awayFig.document, id);
      const caption = alt ? `<figcaption><span>${esc(alt)}</span></figcaption>` : '';
      return svg === undefined ? `<span class="v-fig-missing">${esc(alt || `${awayFig.document}>${id}`)}</span>` : `<figure class="v-figure v-fig-away" data-document="${esc(awayFig.document)}" data-view="${esc(id)}"><a class="v-figure-pic" href="${esc(awayHref(awayFig.document, id))}">${svg}</a>${caption}</figure>`;
    }
    if (/^view:/i.test(src)) {
      const l = parseViewRef(decodeURIComponent(src.slice(5)));
      note(env.figures, l.view, (v) => v === l.view);
      return `<span class="v-fig" data-view="${esc(l.view)}"${l.target ? ` data-target="${esc(l.target)}"` : ''} data-caption="${esc(alt)}"></span>`;
    }
    // A thing of the hub, drawn for the reader when they read the page: its words stand in until then, and in a copy that leaves the hub.
    const embed = embedOf(src);
    if (embed) {
      note(env.embeds, embed, (e) => e === embed);
      return `<span class="v-embed" data-embed="${esc(embed)}" data-caption="${esc(alt)}">${esc(alt || embed)}</span>`;
    }
    if (/^https?:/i.test(src)) return `<img src="${esc(src)}" alt="${esc(alt)}" loading="lazy" referrerpolicy="no-referrer">`;
    const missing = `<span class="v-fig-missing">${esc(alt || src)}</span>`;
    if (env.attached && !/^[a-z][a-z0-9+.-]*:/i.test(src)) return attachedHtml(env.attached, src, alt, linkedAt(tokens, i), esc) ?? missing;
    const path = /^[a-z][a-z0-9+.-]*:/i.test(src) ? undefined : docFilePath(src);
    if (path === undefined) {
      note(env.refused, src, (r) => r === src);
      return missing;
    }
    note(env.files, path, (f) => f === path);
    // A film plays where it stands, and its still is the picture of its own name; a page with no still shows the first frame.
    if (isFilm(path)) {
      const film = env.draw?.(path);
      if (film === undefined) return missing;
      const still = env.draw?.(stillOf(path));
      return `<span class="v-film" data-film="${esc(path)}"><video controls muted playsinline preload="${still === undefined ? 'metadata' : 'none'}"${still === undefined ? '' : ` poster="${esc(still)}"`} src="${esc(film)}" aria-label="${esc(alt)}"></video>${alt ? `<span class="v-film-says">${esc(alt)}</span>` : ''}</span>`;
    }
    // A practice is done on the page of the guide itself; anywhere else its name says where.
    if (isPractice(path)) return `<span class="v-practice" data-practice="${esc(path)}">${esc(alt)}. Try it in the guide.</span>`;
    const href = env.draw?.(path);
    return href === undefined ? missing : `<img class="v-file" src="${esc(href)}" alt="${esc(alt)}" data-file="${esc(path)}" loading="lazy">`;
  };

  md.renderer.rules['table_open'] = () => '<div class="v-table"><table>';
  md.renderer.rules['table_close'] = () => '</table></div>';
  return md;
}

let shared: MarkdownIt | undefined;

/**
 * Renders one doc view's Markdown. `viewId` is the view's own id, so
 * `#heading` links stay on the page. Without `files` an attached picture
 * draws as missing; the page still lists it. `attached` answers the files
 * the text's own thing carries, each embedded by its bare name.
 */
export function renderDoc(viewId: string, markdown: string, files?: DocFiles, away?: DocAway, links?: KeyLinks, attached?: DocAttached): DocPage {
  shared ??= build();
  const env = envOf(viewId, files, away, links, attached);
  const tokens: Token[] = shared.parse(markdown, env);
  const html = shared.renderer.render(tokens, shared.options, env);
  return { html, headings: env.headings, nodes: env.nodes, figures: env.figures, links: env.links, decisions: env.decisions, items: env.items, keys: env.keys, terms: env.terms, files: env.files, refused: env.refused, prompts: env.prompts, sections: sectionsOf(tokens), away: env.awayRefs, embeds: env.embeds, paths: env.paths };
}

/** A page's Markdown as the blocks and marks it is drawn from, for the page editor to read a page the way a reader's page does. */
export function docTokens(markdown: string): Token[] {
  shared ??= build();
  return shared.parse(markdown, envOf('', undefined, undefined, undefined));
}

/** One line of Markdown as HTML with no block around it: its links, keys, bold, and code are drawn, and a mark that would open a block stays words. */
export function renderLine(markdown: string, links?: KeyLinks): string {
  shared ??= build();
  return shared.renderInline(markdown, envOf('', undefined, undefined, links));
}

function envOf(viewId: string, files: DocFiles | undefined, away: DocAway | undefined, links: KeyLinks | undefined, attached?: DocAttached): Env {
  return { viewId, headings: [], nodes: [], figures: [], links: [], decisions: [], items: [], keys: [], terms: [], keyLinks: links, files: [], refused: [], prompts: [], draw: files, attached, taken: new Set(), awayRefs: [], embeds: [], paths: [], away };
}

/** What one piece of prose names outside its document: a key, a marked item, record, or term, or a web or mail address. */
function nameOf(t: Token): string | undefined {
  if (t.type === 'keyref') return `item:${t.content}`;
  const ref = t.type === 'noderef' ? (t.meta as { node: string }).node : t.type === 'link_open' ? (t.attrGet('href') ?? '') : '';
  const marked = /^(item|decision|term):(.+)$/i.exec(t.type === 'link_open' ? readable(ref) : ref);
  if (marked) return `${marked[1]!.toLowerCase()}:${marked[2]!.trim()}`;
  return t.type === 'link_open' && /^(https?:|mailto:|\/)/i.test(ref) ? ref : undefined;
}

/** Cuts the parsed page at its headings, after the heading rule gave each its anchor. */
function sectionsOf(tokens: readonly Token[]): DocSection[] {
  interface Open { id: string; heading: string; nodes: string[]; views: string[]; text: string[]; names: string[] }
  const out: Open[] = [{ id: '', heading: '', nodes: [], views: [], text: [], names: [] }];
  let inHeading = false;
  for (const t of tokens) {
    if (t.type === 'heading_open') {
      out.push({ id: t.attrGet('data-anchor') ?? '', heading: '', nodes: [], views: [], text: [], names: [] });
      inHeading = true;
      continue;
    }
    if (t.type === 'heading_close') {
      inHeading = false;
      continue;
    }
    if (t.type !== 'inline') continue;
    const cur = out[out.length - 1]!;
    // A key and the words around it were one run of text before the key was cut out, and read as one again.
    let run = false;
    for (const k of t.children ?? []) {
      const named = nameOf(k);
      if (named !== undefined) note(cur.names, named, (n) => n === named);
      const words = k.type === 'text' || k.type === 'keyref';
      if (words && run && !inHeading) {
        cur.text[cur.text.length - 1] += k.content;
        continue;
      }
      run = words;
      if (inHeading) {
        if (k.type === 'text' || k.type === 'code_inline' || k.type === 'keyref') cur.heading += k.content;
        continue;
      }
      if (k.type === 'text' || k.type === 'keyref') cur.text.push(k.content);
      else if (k.type === 'noderef') {
        const { node, text } = k.meta as { node: string; text: string };
        // A box of another document counts as a box the section names (VAN-3040).
        if (!/^(decision|item|term):/i.test(node)) note(cur.nodes, node, (n) => n === node);
        if (text) cur.text.push(text);
      } else if (k.type === 'link_open' || k.type === 'image') {
        const href = k.attrGet(k.type === 'image' ? 'src' : 'href') ?? '';
        if (/^node:/i.test(href)) note(cur.nodes, decodeURIComponent(href.slice(5)), (n) => n === decodeURIComponent(href.slice(5)));
        else if (/^view:/i.test(href)) {
          const l = parseViewRef(decodeURIComponent(href.slice(5)));
          note(cur.views, l.view, (v) => v === l.view);
          if (l.kind === 'node' && l.target) note(cur.nodes, l.target, (n) => n === l.target);
        }
      }
    }
  }
  return out
    .filter((s) => s.id !== '' || s.text.length || s.nodes.length || s.views.length || s.names.length)
    .map((s) => {
      const text = s.text.join(' ').replace(/\s+/g, ' ').trim();
      return { id: s.id, heading: s.heading.trim(), nodes: s.nodes, views: s.views, text, words: text ? text.split(' ').length : 0, names: s.names };
    });
}

/**
 * The page with each named section cut out: its heading and everything
 * under it, up to the next heading of the same or a higher level. A
 * heading is named by the anchor renderDoc gives it, so a cut matches the
 * page's links. `mark` stands where each cut section was; with none, the
 * section leaves no trace.
 */
export function cutSections(markdown: string, anchors: ReadonlySet<string>, mark?: (heading: DocHeading) => string): string {
  if (!anchors.size) return markdown;
  const lines = markdown.split('\n');
  const out: string[] = [];
  let at = 0;
  for (const s of sectionSpans(markdown)) {
    if (!anchors.has(s.heading.id) || s.from < at) continue;
    out.push(...lines.slice(at, s.from));
    if (mark) out.push(mark(s.heading), '');
    at = s.to;
  }
  out.push(...lines.slice(at));
  return out.join('\n');
}

/** One named section of a page, heading and all, as cutSections cuts it; undefined when no heading has that anchor. */
export function sectionText(markdown: string, anchor: string): { readonly heading: DocHeading; readonly text: string } | undefined {
  const s = sectionSpans(markdown).find((x) => x.heading.id === anchor);
  return s ? { heading: s.heading, text: markdown.split('\n').slice(s.from, s.to).join('\n') } : undefined;
}

/** Each heading's section as a span of lines: from its heading to the next heading of the same or a higher level. */
function sectionSpans(markdown: string): { readonly heading: DocHeading; readonly from: number; readonly to: number }[] {
  shared ??= build();
  const env = envOf('', undefined, undefined, undefined);
  const tokens: Token[] = shared.parse(markdown, env);
  const total = markdown.split('\n').length;
  const starts: { line: number; heading: DocHeading }[] = [];
  let h = 0;
  for (const t of tokens) if (t.type === 'heading_open' && t.map) starts.push({ line: t.map[0], heading: env.headings[h++]! });
  return starts.map((s, i) => ({ heading: s.heading, from: s.line, to: starts.slice(i + 1).find((n) => n.heading.level <= s.heading.level)?.line ?? total }));
}
