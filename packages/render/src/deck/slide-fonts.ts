/**
 * The faces an HTML slide names (VAN-3033). A slide is shown live in each
 * reader's browser and drawn to a picture by the renderer; it looks the
 * same in both only when every face it leans on is one it carries
 * (`@font-face` with its file) or one of the slide font set. A face named
 * first that is neither, a family word such as `sans-serif` first, or no
 * face at all, leaves the choice to each browser, and the save refuses it.
 */
import { slideFamilies } from '../fonts.ts';
import { htmlRefs, joinPath } from './html.ts';

/** Words that name no face but leave the pick to the browser. */
const FAMILY_WORDS = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'math', 'emoji', 'fangsong', '-apple-system', 'blinkmacsystemfont']);
/** Values that take a face from elsewhere in the page, which is checked where it is set. */
const FROM_ELSEWHERE = new Set(['inherit', 'initial', 'unset', 'revert', 'revert-layer']);
/** `font` values that name the system's own face for a part of the screen. */
const SYSTEM_FONTS = new Set(['caption', 'icon', 'menu', 'message-box', 'small-caption', 'status-bar']);

interface Declaration {
  readonly prop: string;
  readonly value: string;
  /** Inside an `@font-face` rule. */
  readonly face: boolean;
}

/** A stylesheet's declarations, with comments gone and quotes kept whole. */
function declarations(css: string, top = false): Declaration[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const out: Declaration[] = [];
  const blocks: boolean[] = [];
  let quote = '';
  let start = 0;
  const take = (end: number): void => {
    const part = text.slice(start, end);
    const colon = part.indexOf(':');
    if ((blocks.length || top) && colon > 0) out.push({ prop: part.slice(0, colon).trim().toLowerCase(), value: part.slice(colon + 1).replace(/!important\s*$/i, '').trim(), face: blocks.includes(true) });
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quote) {
      if (c === quote) quote = '';
      else if (c === '\\') i++;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === '{') {
      blocks.push(/^\s*@font-face\b/i.test(text.slice(start, i)));
      start = i + 1;
    } else if (c === ';' || c === '}') {
      take(i);
      if (c === '}') blocks.pop();
      start = i + 1;
    }
  }
  take(text.length);
  return out;
}

/** A list split at its top-level commas, quotes and brackets kept whole. */
function items(value: string): string[] {
  const out: string[] = [];
  let depth = 0, quote = '', start = 0;
  for (let i = 0; i < value.length; i++) {
    const c = value[i]!;
    if (quote) quote = c === quote ? '' : quote;
    else if (c === '"' || c === "'") quote = c;
    else if (c === '(') depth++;
    else if (c === ')') depth--;
    else if (c === ',' && depth === 0) (out.push(value.slice(start, i).trim()), (start = i + 1));
  }
  out.push(value.slice(start).trim());
  return out.filter(Boolean);
}

/** The family list of a `font` shorthand: what follows its size and line height. */
function shorthandFamilies(value: string): string | undefined {
  const m = /(?:^|\s)(?:[\d.]+(?:px|pt|pc|em|rem|ex|ch|%|vw|vh|vmin|vmax|cm|mm|in|q|lh)|xx-small|x-small|small|medium|large|x-large|xx-large|smaller|larger|(?:calc|clamp|min|max|var)\([^)]*\))(?:\s*\/\s*\S+)?\s+(.+)$/i.exec(value.trim());
  return m?.[1];
}

/** A custom property's name and its fallback, when `text` is wholly one `var()`. */
function varOf(text: string): { name: string; fallback?: string } | undefined {
  const m = /^var\(\s*(--[\w-]+)\s*(?:,\s*([\s\S]*))?\)$/.exec(text.trim());
  return m ? { name: m[1]!, ...(m[2] !== undefined ? { fallback: m[2] } : {}) } : undefined;
}

/** The faces a slide's styles may name first, each as written; `{word}` for a family word. */
type First = { readonly face: string } | { readonly word: string };

function firsts(value: string, vars: ReadonlyMap<string, readonly string[]>, depth = 0): First[] {
  const first = items(value)[0];
  if (first === undefined || depth > 8) return [];
  const v = varOf(first);
  if (v) {
    const set = vars.get(v.name) ?? (v.fallback !== undefined ? [v.fallback] : []);
    return set.flatMap((x) => firsts(x, vars, depth + 1));
  }
  if (/^["']/.test(first)) return [{ face: first.slice(1, -1).trim() }];
  const lower = first.toLowerCase();
  if (FROM_ELSEWHERE.has(lower)) return [];
  if (FAMILY_WORDS.has(lower)) return [{ word: first }];
  return [{ face: first.replace(/\s+/g, ' ') }];
}

/** Every stylesheet a slide reads: its `<style>` blocks, its `style` attributes, and the stylesheets it names, followed through theirs. */
function styleTexts(path: string, read: (path: string) => Uint8Array | undefined): { css: string; top: boolean }[] {
  const html = read(path);
  if (!html) return [];
  const text = new TextDecoder().decode(html);
  const out: { css: string; top: boolean }[] = [];
  for (const m of text.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)) out.push({ css: m[1]!, top: false });
  for (const m of text.matchAll(/\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) out.push({ css: (m[1] ?? m[2] ?? '').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&'), top: true });
  const seen = new Set<string>([path]);
  const walk = (file: string, body: string): void => {
    const dir = file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '';
    for (const ref of htmlRefs(body)) {
      const at = joinPath(dir, ref);
      if (at === undefined || seen.has(at) || !/\.css$/i.test(at)) continue;
      seen.add(at);
      const css = read(at);
      if (!css) continue;
      const t = new TextDecoder().decode(css);
      out.push({ css: t, top: false });
      walk(at, t);
    }
  };
  walk(path, text);
  return out;
}

/** What is wrong with the faces an HTML slide names, one line each; none when every face it leans on is carried. */
export function slideFontProblems(path: string, read: (path: string) => Uint8Array | undefined): string[] {
  const all = styleTexts(path, read).flatMap((s) => declarations(s.css, s.top));
  const own = new Set(all.filter((d) => d.face && d.prop === 'font-family').flatMap((d) => firsts(d.value, new Map())).flatMap((f) => ('face' in f ? [f.face.toLowerCase()] : [])));
  const set = slideFamilies();
  const vars = new Map<string, string[]>();
  for (const d of all) if (!d.face && d.prop.startsWith('--')) vars.set(d.prop, [...(vars.get(d.prop) ?? []), d.value]);
  const named: First[] = [];
  let any = false;
  for (const d of all) {
    if (d.face) continue;
    const list = d.prop === 'font-family' ? d.value : d.prop === 'font' && !SYSTEM_FONTS.has(d.value.toLowerCase()) && !FROM_ELSEWHERE.has(d.value.toLowerCase()) ? (varOf(d.value) ? d.value : shorthandFamilies(d.value)) : undefined;
    if (list === undefined) continue;
    any = true;
    named.push(...firsts(list, vars));
  }
  if (!any) return ['it names no face, so each browser would pick its own'];
  const problems = new Set<string>();
  for (const f of named) {
    if ('word' in f) problems.add(`it names ${f.word} first, which leaves the face to each browser`);
    else if (!own.has(f.face.toLowerCase()) && !set.has(f.face.toLowerCase())) problems.add(`it names "${f.face}" first, which neither the slide nor the slide font set carries`);
  }
  return [...problems];
}
