// upstream: t3code timeline.html@48a7249eb284e83f8e327445d2b6b6a05a174cd2
/**
 * A page Sprout drew, as the hub serves it to its frame: a small script
 * goes in at the head of the page, ahead of its own styles, so the page
 * takes the person's theme (from its address, then as it changes), tells
 * the frame how tall it is, opens its links in a new tab, and hands
 * Escape back to the conversation. The frame fits the page, so the page
 * never scrolls inside it and takes the reader's scroll.
 *
 * The page is served under its own policy: sandboxed, so it has no origin
 * and holds none of the person's sign-in even when opened on its own, and
 * reaching nothing outside itself.
 */
import { framedBy } from '../http.ts';
import { VIEWPORT } from '../../../render/src/viewport.ts';
import { PAGE_FRAME, pageThemeCss } from '../../../render/src/tokens.ts';

/** What a page posts when its height changes, as an MCP app does. */
const SIZE_CHANGED = 'ui/notifications/size-changed';
/** What a page posts when Escape went unused in it. */
const KEY_DOWN = 'sprout/notifications/keydown';
/** What the frame posts a page when the person's theme changes, as an MCP app host does. */
const HOST_CONTEXT_CHANGED = 'ui/notifications/host-context-changed';
/** The key of the theme in a page's address. */
const THEME_KEY = 'sprout-theme';

/** What a page may do and reach: run its own scripts and styles, show its own pictures and faces, open a link in a tab of its own, and nothing else. It is drawn on the hub's own pages, and in the panel beside a member's. */
export const pagePolicy = (members: readonly string[]): string => [
  'sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox',
  "default-src 'none'",
  "script-src 'unsafe-inline'",
  "style-src 'unsafe-inline'",
  'img-src data: blob:',
  'font-src data:',
  'media-src data: blob:',
  framedBy(members),
].join('; ');

/** The person's theme, as a page reads it: light or dark, and the colors and faces it names. */
export interface PageTheme {
  readonly appearance: 'light' | 'dark';
  readonly variables: Readonly<Record<string, string>>;
}

const BASE_CSS =
  'html{box-sizing:border-box;padding:8px;background:var(--background);color:var(--foreground);font-family:var(--font-sans);font-size:14px;line-height:1.5;-webkit-font-smoothing:antialiased;-webkit-text-size-adjust:100%;scrollbar-width:none}' +
  'html::-webkit-scrollbar{display:none}body{margin:0}code,kbd,pre,samp{font-family:var(--font-mono)}' +
  ':where(:focus-visible){outline:2px solid var(--primary)}:focus-visible{outline-width:2px!important;outline-offset:-2px!important}';

const BOOTSTRAP_SCRIPT = `(function(){var s=document.getElementById("sprout-theme"),b=${JSON.stringify(BASE_CSS)};function a(t){if(!s||!t||typeof t!=="object"||!t.variables||typeof t.variables!=="object")return;var c=":root{color-scheme:"+(t.appearance==="light"?"light":"dark")+";";for(var k in t.variables){if(/^--[a-z0-9-]+$/.test(k))c+=k+":"+String(t.variables[k]).replace(/[;{}<>]/g,"")+";";}s.textContent=c+"}"+b;}try{var m=/[#&]${THEME_KEY}=([^&]*)/.exec(location.hash);if(m)a(JSON.parse(decodeURIComponent(m[1])));}catch(e){}if(window.parent===window)return;window.addEventListener("message",function(e){var d=e.data,p=d&&d.params;if(e.source===window.parent&&d&&d.jsonrpc==="2.0"&&d.method===${JSON.stringify(HOST_CONTEXT_CHANGED)}&&p&&p.styles)a({appearance:p.theme,variables:p.styles.variables});});var h,o,z=function(){var r=document.documentElement,v=Math.ceil(r.scrollHeight>r.clientHeight?r.scrollHeight:r.getBoundingClientRect().height);if(v===h)return;h=v;window.parent.postMessage({jsonrpc:"2.0",method:${JSON.stringify(SIZE_CHANGED)},params:{height:v}},"*");};if(window.ResizeObserver){o=new ResizeObserver(z);o.observe(document.documentElement);}document.addEventListener("DOMContentLoaded",function(){if(o&&document.body)o.observe(document.body);z();});window.addEventListener("load",z);document.addEventListener("click",function(e){var l=e.composedPath().find(function(t){return t&&t.matches&&t.matches("a[href]");});if(l){l.setAttribute("target","_blank");l.setAttribute("rel","noopener");}},true);window.addEventListener("keydown",function(e){if(!e.isTrusted||e.key!=="Escape"||e.isComposing||e.repeat||document.fullscreenElement)return;var f=function(v){if(v!==e||e.defaultPrevented)return;window.parent.postMessage({jsonrpc:"2.0",method:${JSON.stringify(KEY_DOWN)},params:{key:e.key}},"*");};window.addEventListener("keydown",f);setTimeout(function(){window.removeEventListener("keydown",f);});},true);})();`;

/** The frame's height for a page: the height the page reported, within bounds, else the least. */
export function htmlPageFrameHeight(contentHeight?: number): number {
  if (contentHeight === undefined) return PAGE_FRAME.min;
  return Math.min(PAGE_FRAME.maxFit, Math.max(PAGE_FRAME.min, Math.ceil(contentHeight)));
}

/** A file name for a page, from its title. */
export function htmlPageFileName(title: string): string {
  const name = title
    .replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
    .replace(/\p{Surrogate}$/u, '')
    .trim();
  return `${name || 'Page'}.html`;
}

/** The height a page reported, or nothing when the message is something else. */
export function readHtmlPageContentHeight(data: unknown): number | undefined {
  if (typeof data !== 'object' || data === null) return undefined;
  const { jsonrpc, method, params } = data as Record<string, unknown>;
  if (jsonrpc !== '2.0' || method !== SIZE_CHANGED) return undefined;
  const height = typeof params === 'object' && params !== null ? (params as { height?: unknown }).height : undefined;
  return typeof height === 'number' && Number.isFinite(height) && height > 0 ? height : undefined;
}

/** Whether a page handed back an Escape it did not use. */
export function isHtmlPageEscape(data: unknown): boolean {
  if (typeof data !== 'object' || data === null) return false;
  const { jsonrpc, method } = data as Record<string, unknown>;
  return jsonrpc === '2.0' && method === KEY_DOWN;
}

/** The theme as the end of a page's address, which the page reads as it loads. */
export function pageThemeFragment(theme: PageTheme): string {
  return `#${THEME_KEY}=${encodeURIComponent(JSON.stringify(theme))}`;
}

/** What the frame posts a page when the theme changes. */
export function pageThemeMessage(theme: PageTheme): { readonly jsonrpc: '2.0'; readonly method: string; readonly params: { readonly theme: string; readonly styles: { readonly variables: PageTheme['variables'] } } } {
  return { jsonrpc: '2.0', method: HOST_CONTEXT_CHANGED, params: { theme: theme.appearance, styles: { variables: theme.variables } } };
}

// The tag patterns below stop at the next `<` outside a quoted value, so matching stays linear in
// the length of the document.
function hasViewportMeta(markup: string): boolean {
  for (const [, attrs = ''] of markup.matchAll(/<meta(?=[\s/])((?:[^"'<>]|"[^"]*"|'[^']*')*)>/gi)) {
    for (const [, attrName, doubleQuoted, singleQuoted, unquoted] of attrs.matchAll(/([^\s"'/<=>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
      if (attrName?.toLowerCase() === 'name') {
        const value = doubleQuoted ?? singleQuoted ?? unquoted;
        if (value?.toLowerCase() === 'viewport') return true;
        break;
      }
    }
  }
  return false;
}

function headMarkup(markup: string, own: string): string {
  return [
    /<meta\s[^<>]*charset/i.test(markup.slice(0, 4096)) ? '' : '<meta charset="utf-8">',
    hasViewportMeta(markup) ? '' : VIEWPORT,
    own,
  ].join('');
}

// Blank inert content without shifting offsets so it cannot receive the bootstrap.
const blankNonMarkup = (html: string): string => {
  const scan = html.replace(/<!--(?:-?>|[\s\S]*?(?:--!?>|$))|<(script|style|textarea|title|xmp|iframe|noembed|noframes|noscript)\b[\s\S]*?(?:<\/\1\s*>|$)|<plaintext\b[\s\S]*$/gi, (match) => ' '.repeat(match.length));
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  let at = 0;
  for (const match of scan.matchAll(/<(\/?)template(?:\s(?:[^"'<>]|"[^"]*"|'[^']*')*)?\/?>/gi)) {
    if (!match[1]) {
      if (depth++ === 0) start = match.index;
    } else if (depth > 0 && --depth === 0) {
      const end = match.index + match[0].length;
      parts.push(scan.slice(at, start), ' '.repeat(end - start));
      at = end;
    }
  }
  if (depth > 0) {
    parts.push(scan.slice(at, start), ' '.repeat(scan.length - start));
    at = scan.length;
  }
  parts.push(scan.slice(at));
  return parts.join('');
};

/** The page with its theme and script at the head, ahead of its own. */
export const injectHtmlPageBootstrap = (html: string): string => injectHead(html, `<style id="sprout-theme">${BASE_CSS}</style><script>${BOOTSTRAP_SCRIPT}</script>`);

/** A page opened on its own, outside any frame: the hub's theme under the page names, ahead of its own styles, and nothing else. */
export const injectHtmlPageTheme = (html: string): string => injectHead(html, `<style>${pageThemeCss()}</style>`);

function injectHead(html: string, own: string): string {
  const scan = blankNonMarkup(html);
  const markup = headMarkup(scan, own);
  const headOpen = /<head(?:\s(?:[^"'<>]|"[^"]*"|'[^']*')*)?>/i.exec(scan);
  if (headOpen) {
    const at = headOpen.index + headOpen[0].length;
    return html.slice(0, at) + markup + html.slice(at);
  }
  const htmlOpen = /<html(?:\s(?:[^"'<>]|"[^"]*"|'[^']*')*)?>/i.exec(scan);
  if (htmlOpen) {
    const at = htmlOpen.index + htmlOpen[0].length;
    return `${html.slice(0, at)}<head>${markup}</head>${html.slice(at)}`;
  }
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html);
  if (doctype) {
    const at = doctype[0].length;
    return `${html.slice(0, at)}<head>${markup}</head>${html.slice(at)}`;
  }
  return `<!doctype html><head>${markup}</head>${html}`;
}
