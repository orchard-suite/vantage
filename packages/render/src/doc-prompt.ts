/**
 * A prompt for Sprout inside a page (VAN-5099): a fenced code block whose language is
 * `prompt`, with a title after it when it has one. A page draws it as its
 * own block, words first, and the app gives it a button that starts a chat
 * with those words. The words are literal: nothing in them is Markdown, and
 * nothing in them is hidden, because the reader's own Sprout is what runs
 * them. A blank the reader fills in shows by its name (prompt-blanks.ts).
 * The buttons are drawn hidden, and only the app shows them, so a
 * page read as a file, a slide, or an embed shows the words alone.
 *
 * Runs in a browser too, so the app's chat draws the same block.
 */
import { promptParts, promptText, withoutBlanks } from './prompt-blanks.ts';

/** The language a fence names to be a prompt. */
export const PROMPT_LANGUAGE = 'prompt';

/** What a block with no title says in a title's place. */
export const PROMPT_UNTITLED = 'Prompt for Sprout';

/** The longest prompt a page may hold: what one message to Sprout may hold. */
export const PROMPT_MAX_CHARS = 20_000;

export interface DocPrompt {
  readonly title?: string;
  /** The prompt as its page writes it, blanks and all: hidden characters taken out. */
  readonly words: string;
  /** The page wrote characters a reader cannot see. */
  readonly hidden: boolean;
}

/**
 * Characters that take no room on the screen, or turn the order of the ones
 * that do. A joiner between two letters of a script that needs it, and one
 * look mark after an emoji, stay: they change how the letters beside them
 * are drawn.
 */
const HIDDEN = new RegExp(
  [
    '[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\u007F-\\u009F\\u00AD\\u034F\\u061C\\u115F\\u1160\\u17B4\\u17B5\\u180B-\\u180F\\u200B\\u200E\\u200F\\u2028-\\u202E\\u2060-\\u206F\\u3164\\uFEFF\\uFFA0\\uFFF0-\\uFFFB]',
    '[\\u{E0000}-\\u{E0FFF}]',
    '(?<![^\\u0000-\\u007F\\u200C\\u200D])[\\u200C\\u200D]',
    '[\\u200C\\u200D](?![^\\u0000-\\u007F\\u200C\\u200D])',
    '(?<=^|[\\s\\uFE00-\\uFE0F])[\\uFE00-\\uFE0F]',
  ].join('|'),
  'gu',
);

/** The text with every character a reader cannot see taken out. */
export function visibleText(text: string): string {
  return text.replace(HIDDEN, '');
}

/** The prompt a fence holds, or undefined when the fence is of another language. `info` is what follows the fence's marks. */
export function promptOf(info: string, content: string): DocPrompt | undefined {
  const m = /^prompt(?:\s+(.*))?$/su.exec(info.trim());
  if (!m) return undefined;
  const title = visibleText(m[1] ?? '').trim();
  const words = visibleText(content).replace(/^(?:[^\S\n]*\n)+/u, '').trimEnd();
  return { ...(title ? { title } : {}), words, hidden: visibleText(info) !== info || visibleText(content) !== content };
}

/** The prompt as words alone, for where nobody can fill it in: a blank is its name in brackets. */
export const promptRead = (p: DocPrompt): string => promptText(promptParts(p.words), (b) => `[${b.name}]`);

/** Words that were sent as a page's fence, longer than any the words hold. What looks like a blank in them was not one. */
export function promptFence(sent: string): string {
  const words = withoutBlanks(sent);
  const longest = Math.max(2, ...[...words.matchAll(/`+/g)].map((m) => m[0].length));
  const marks = '`'.repeat(longest + 1);
  return `${marks}${PROMPT_LANGUAGE}\n${words.trim()}\n${marks}\n`;
}

const line = (path: string): string => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path}"/></svg>`;
/** Sprout's leaf, as a prompt wears it. */
export const promptLeaf = (size: number): string => `<svg class="v-prompt-leaf" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22V11"/><path d="M12 15C8 15 5 12.5 5 8.5C9 8.5 12 11 12 15Z" fill="currentColor" fill-opacity=".18"/><path d="M12 12C12 8 14.5 5 18.5 5C18.5 9 16 12 12 12Z" fill="currentColor" fill-opacity=".18"/></svg>`;
const COPY = line('M5.5 5.5h7v8h-7ZM3.5 10.5v-8h7');
const LINK = line('M7 9a3 3 0 0 0 4.2.2l2-2a3 3 0 0 0-4.2-4.2l-1 1M9 7a3 3 0 0 0-4.2-.2l-2 2a3 3 0 0 0 4.2 4.2l1-1');

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The prompt's words as HTML: each blank a mark with its name, which keeps how the page wrote it. */
const wordsHtml = (words: string): string => promptParts(words).map((p) => ('text' in p ? esc(p.text) : `<span class="v-blank" data-blank="${esc(p.raw)}">${esc(p.blank.name)}</span>`)).join('');

/** The block as HTML, its text escaped. */
export function promptHtml(p: DocPrompt): string {
  const name = p.title ?? PROMPT_UNTITLED;
  const button = (act: string, says: string, icon: string): string => `<button type="button" data-prompt="${act}" title="${says}" aria-label="${says}">${icon}</button>`;
  return `<div class="v-prompt" role="group" aria-label="${esc(p.title ? `${PROMPT_UNTITLED}: ${p.title}` : PROMPT_UNTITLED)}"><div class="v-prompt-in"><div class="v-prompt-t${p.title ? '' : ' plain'}">${promptLeaf(18)}<span>${esc(name)}</span></div><div class="v-prompt-i">${button('copy', 'Copy the prompt', COPY)}${button('link', 'Copy a link to this prompt', LINK)}</div><button type="button" class="btn v-prompt-go" data-prompt="open" aria-haspopup="dialog">Open in Sprout</button><div class="v-prompt-w">${wordsHtml(p.words)}</div></div></div>\n`;
}

/** How the block looks, wherever a page is drawn. The app's own style shows its buttons. */
export const PROMPT_CSS = `.v-prompt{container-type:inline-size;margin:0 0 1.1em}
.v-prompt-in{display:grid;grid-template-columns:minmax(0,1fr) auto auto;grid-template-areas:"t i g" "w w w";align-items:center;column-gap:6px;border:1px solid var(--line2);border-radius:var(--r-l);background:var(--raise);padding:9px 10px 13px 14px}
.v-prompt-t{grid-area:t;display:flex;align-items:center;gap:7px;min-width:0;font:590 var(--fs-m)/1.35 var(--font);color:var(--ink)}
.v-prompt-t>span{min-width:0;overflow-wrap:anywhere}
.v-prompt-t.plain{color:var(--muted);font-weight:510}
.v-prompt-leaf{flex:none;color:var(--leaf)}
.v-prompt-i{grid-area:i;display:flex;gap:2px}
.v-prompt-i button{place-items:center;width:30px;height:30px;padding:0;border:0;border-radius:var(--r-s);background:none;color:var(--muted);cursor:pointer}
.v-prompt-i button:hover{background:var(--hover);color:var(--ink)}
.v-prompt button{display:none}
.v-prompt-go{grid-area:g}
.v-prompt-w{grid-area:w;margin:7px 0 0;white-space:pre-wrap;overflow-wrap:anywhere;font:400 var(--fs-l)/1.6 var(--font);color:var(--ink2)}
.v-blank{border-radius:var(--r-xs);background:color-mix(in srgb,var(--leaf) 13%,transparent);color:var(--ink);padding:1px 6px;font-weight:510;-webkit-box-decoration-break:clone;box-decoration-break:clone}
@container (max-width:470px){.v-prompt-in{grid-template-columns:minmax(0,1fr) auto;grid-template-areas:"t i" "w w" "g g";padding:8px 12px 12px 14px}.v-prompt-i button{width:40px;height:40px}.v-prompt .v-prompt-go{margin-top:12px;min-height:44px;width:100%}}`;
