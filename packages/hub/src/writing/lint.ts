/**
 * What reads hard in an item a person or an agent wrote, by the
 * organization's writing rules (VAN-3150). It only warns: prose is too
 * varied to refuse, so a write keeps its text and hears what to fix.
 */
import type { Writing } from './settings.ts';

/** A key such as SHOP-2001 or SHOPW-12 that no title in brackets follows. */
const BARE_KEY = /\b([A-Z][A-Z0-9]{1,9}-\d+)\b(?!\s*\()/g;
/** Names shaped like keys that are not: an encoding, a hash, a standard. */
const NOT_KEYS = /^(?:UTF|SHA|ISO|AES|TLS|SSL|MD|ES|RFC|COVID)-/;
const CODE = /`[^`\n]+`/;

/** How many words a line holds. */
const words = (s: string): number => s.split(/\s+/).filter(Boolean).length;

interface Section {
  readonly name: string;
  readonly lines: string[];
}

/** The opening (name ''), then each `## ` section in order. */
function sections(body: string): Section[] {
  const out: Section[] = [{ name: '', lines: [] }];
  let fenced = false;
  for (const line of body.split('\n')) {
    if (line.startsWith('```')) fenced = !fenced;
    const h = !fenced && /^##\s+(.+?)\s*$/.exec(line);
    if (h) out.push({ name: h[1]!.toLowerCase(), lines: [] });
    else out.at(-1)!.lines.push(fenced ? '' : line);
  }
  return out;
}

/** Bare keys in the text, each once, in order: a link's words count as its text, code does not. */
function bareKeys(text: string): string[] {
  const plain = text.replace(/`[^`\n]+`/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1');
  return [...new Set([...plain.matchAll(BARE_KEY)].map((m) => m[1]!).filter((k) => !NOT_KEYS.test(k)))];
}

/** The hub's inside words a text holds, each with the everyday words for it, in the order the rules list them: code and a link's address do not count. */
export function insideWords(w: Pick<Writing, 'plain'>, text: string): string[] {
  const plain = text.replace(/`[^`\n]+`/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').toLowerCase();
  return Object.entries(w.plain)
    .filter(([word]) => new RegExp(`(^|[^a-z0-9-])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9-])`).test(plain))
    .map(([word, say]) => `"${word}" is the hub's word; say "${say}"`);
}

/**
 * The lines that read hard, each one thing to fix, at most `max`. A title
 * is checked when it is sent; a body when it is.
 */
export function lintItem(w: Writing, item: { readonly title?: string | undefined; readonly body?: string | undefined }, max = 6): string[] {
  const out: string[] = [];
  const l = w.limits;
  if (item.title !== undefined && item.title.length > l.title) out.push(`the title is ${item.title.length} characters; keep it to ${l.title}, in the reader's words`);
  const body = item.body?.trim();
  if (!body && item.title !== undefined) out.push(...insideWords(w, item.title).slice(0, 3));
  if (body) {
    const parts = sections(body);
    const agent = w.sections.agent.toLowerCase();
    const opening = parts[0]!.lines.join(' ').replace(/\s+/g, ' ').trim();
    const done = parts.find((s) => s.name === 'done when');
    if (!opening && parts.length > 1) out.push('open with a line or two that says what changes, and for whom, before any section');
    else if (opening.length > l.opening) out.push(`the opening is ${opening.length} characters; keep it to ${l.opening} and move the rest below`);
    if (CODE.test(opening)) out.push(`the opening holds code; say it plainly and put the exact name under ## ${w.sections.agent}`);
    if (done && words(body) > 80 && !parts.some((s) => s.name === w.sections.why.toLowerCase())) out.push(`say why under ## ${w.sections.why}: the problem someone has today, in two to four sentences`);
    if (done) {
      let n = 0;
      for (const line of done.lines) {
        const top = /^[-*]\s+(.*)$/.exec(line);
        if (!top) continue;
        n += 1;
        const text = top[1]!.replace(/^\((?:picture|live)\)\s*/, '').replace(/\s*\((?:picture|live)\)$/, '');
        if (words(text) > l.line) out.push(`Done when line ${n} is ${words(text)} words; keep it to ${l.line} and put the exact check in a bullet under it`);
        else if (CODE.test(text)) out.push(`Done when line ${n} holds code; say what a person sees, and put the code in a bullet under it`);
      }
    }
    // The checks nested under a line of Done when are the worker's, and so is the last section.
    const upTo = parts.findIndex((s) => s.name === agent);
    const above = (upTo < 0 ? parts : parts.slice(0, upTo)).flatMap((s) => s.lines.filter((x) => !/^\s{2,}[-*]\s/.test(x)));
    out.push(...insideWords(w, `${item.title ?? ''}\n${above.join('\n')}`).slice(0, 3));
    const keys = bareKeys(above.join('\n'));
    if (keys.length) out.push(`${keys.slice(0, 3).join(', ')} ${keys.length === 1 ? 'is' : 'are'} named by key alone above ## ${w.sections.agent}; give each its title, as ${keys[0]} (its title), or say what it decided`);
  }
  return out.slice(0, max);
}

/** The words a write's answer adds when something reads hard, or nothing. */
/** The words an agent's question to a person hears when it holds the hub's inside words, or nothing. */
export const insideLine = (found: readonly string[]): string => (found.length ? `\nreads hard for a person (guide#writing-for-a-person): ${found.slice(0, 3).join('; ')}. Reword it in place with reword: true` : '');

export const lintLine = (found: readonly string[]): string => (found.length ? `\nreads hard for a person (guide#writing-an-item): ${found.map((f, i) => `${i + 1}) ${f}`).join('; ')}` : '');
