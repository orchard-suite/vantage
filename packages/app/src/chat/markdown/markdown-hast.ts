// upstream: t3code markdown.render@04b3b6b2b9f200239a4b6a443add5031b71d4613
/**
 * An answer's Markdown as a tree of elements. The parser is markdown-it,
 * the one the hub's pages are written with, so an answer and a page read
 * one dialect: CommonMark with tables, strikethrough, task lists, alerts
 * (`> [!NOTE]`), and bare web addresses as links, and with math: a formula
 * is an element of its own that carries its source. HTML written in an
 * answer draws when its tag is on the safe list (raw-html.ts), and is shown
 * as its text when it is not. None of it ever runs. A Windows path keeps its
 * backslashes: `C:\Users\me\.config` reads as it is written.
 *
 * A code block knows where it sits in the source, so a reader can tell a
 * fence still being written from a closed one. Headings get ids a link can
 * jump to, and each top block gets the direction of its own words.
 */
import type { Element, ElementContent, Properties, Root, Text } from 'hast';
import MarkdownIt from 'markdown-it';
import cjkFriendly from 'markdown-it-cjk-friendly';
import type StateInline from 'markdown-it/lib/rules_inline/state_inline.mjs';
import type Token from 'markdown-it/lib/token.mjs';
import { rehypeChipPunctuation } from './chip-punctuation.ts';
import { rehypeHeadingIds } from './fragments.ts';
import { rehypeTextDirection } from './markdown-text-direction.ts';
import { isClosedMathFence, markdownMath, mathElement } from './math.logic.ts';
import { markStandaloneImages } from './media.logic.ts';
import { joinRawHtml, markdownRawHtml, rawHtml } from './raw-html.ts';

export interface MarkdownHastOptions {
  /** A line break inside a paragraph breaks the line, as a person's own message reads. */
  readonly breaks: boolean;
  /** `$…$`, `\(…\)`, `$$…$$`, `\[…\]`, and a `math` code block are formulas. */
  readonly math: boolean;
}

/** One parser for each way of reading formulas. */
const parsers: { plain?: MarkdownIt; math?: MarkdownIt } = {};

/** A Windows drive path, from its colon to the end of the word, is the path's own letters: no backslash in it escapes, and nothing in it is markup. */
function drivePath(state: StateInline, silent: boolean): boolean {
  const { src, pos } = state;
  if (src[pos] !== ':') return false;
  const letter = src[pos - 1];
  const before = src[pos - 2];
  if (letter === undefined || !/[A-Za-z]/.test(letter) || (before !== undefined && /\w/.test(before))) return false;
  // A `]` ends the path, and a `\]` before it, so a path can close a link's words.
  const path = /^:[\\/](?:[^\s\\\]]|\\(?!\]))*/.exec(src.slice(pos, state.posMax))?.[0];
  if (path === undefined) return false;
  // Emphasis that closes around the path, and the punctuation after it, stay markup.
  const literal = path.replace(/[*_~]+[)\]}>.,;:!?'"]*$/, '');
  if (!silent) state.pending += literal;
  state.pos += literal.length;
  return true;
}

/** The parser's own test of an address: false for one that runs a script. */
let followable: (url: string) => boolean = () => false;

function parser(math: boolean): MarkdownIt {
  const kept = math ? parsers.math : parsers.plain;
  if (kept) return kept;
  const shared = new MarkdownIt({ html: true, linkify: true, typographer: false });
  // Every link is read as a link, so one the browser must not follow is drawn as its words, not as its source. Its address is dropped where the tree is built.
  followable = shared.validateLink.bind(shared);
  shared.validateLink = () => true;
  // Only an address with its scheme, or one that opens with `www.`, is a link: a guess would link `README.md` to Moldova.
  const { src_domain: domain, src_domain_root: root, src_port: port, src_host_terminator: end, src_path: path } = shared.linkify.re;
  shared.linkify.set({ fuzzyLink: false }).add('www.', {
    validate: new RegExp(`^(?:(?:${domain})\\.)+${root}${port}${end}${path}`, 'i'),
    normalize: (match) => {
      match.url = `http://${match.url}`;
    },
  });
  // CommonMark's flanking rules leave `**文本。**后续` unclosed; this lets CJK emphasis close.
  shared.use(cjkFriendly);
  shared.use(markdownRawHtml);
  shared.inline.ruler.after('text', 'drive_path', drivePath);
  if (math) shared.use(markdownMath);
  parsers[math ? 'math' : 'plain'] = shared;
  return shared;
}

const element = (tagName: string, properties: Properties = {}, children: ElementContent[] = []): Element => ({ type: 'element', tagName, properties, children });
const text = (value: string): Text => ({ type: 'text', value });

/** Where each source line starts and ends, the line break left out. */
interface Lines {
  readonly starts: readonly number[];
  readonly ends: readonly number[];
}

function linesOf(source: string): Lines {
  const starts: number[] = [];
  const ends: number[] = [];
  const breaks = /\r\n|\r|\n/g;
  let start = 0;
  for (let found = breaks.exec(source); found; found = breaks.exec(source)) {
    starts.push(start);
    ends.push(found.index);
    start = found.index + found[0].length;
  }
  starts.push(start);
  ends.push(source.length);
  return { starts, ends };
}

/** The tag a token opens: markdown-it strikes with `s`, GitHub's Markdown with `del`. */
const tagOf = (token: Token): string => (token.tag === 's' ? 'del' : token.tag);

/** A table cell's side, as markdown-it writes it. */
const ALIGNED = /^text-align:(?:left|center|right)$/;

function propertiesOf(token: Token): Properties {
  const properties: Properties = {};
  for (const [name, value] of token.attrs ?? []) {
    if (name === 'class') properties['className'] = value.split(/\s+/).filter(Boolean);
    else if (name === 'start') properties['start'] = Number(value);
    else if (name === 'style' && ALIGNED.test(value)) properties['align'] = value.slice('text-align:'.length);
    else if ((name === 'href' || name === 'src') && !followable(value)) continue;
    else properties[name] = value;
  }
  return properties;
}

function codeBlock(token: Token, source: string, lines: Lines): Element {
  const [language = '', ...rest] = token.info.trim().split(/\s+/);
  const meta = rest.join(' ');
  const properties: Properties = {};
  if (language) properties['className'] = [`language-${language}`];
  if (meta) properties['dataCodeMeta'] = meta;
  // An unclosed fence at the end of the text has no last line break; a closed one always does.
  const code = token.content.endsWith('\n') || token.content === '' ? token.content : `${token.content}\n`;
  const pre = element('pre', {}, [element('code', properties, [text(code)])]);
  const first = token.map?.[0];
  const after = token.map?.[1];
  if (first === undefined || after === undefined) return pre;
  const lineStart = lines.starts[first] ?? 0;
  const opener = token.type === 'fence' ? Math.max(source.slice(lineStart, lines.ends[first]).search(/`{3,}|~{3,}/), 0) : 0;
  const last = Math.min(after, lines.ends.length) - 1;
  pre.position = {
    start: { line: first + 1, column: opener + 1, offset: lineStart + opener },
    end: { line: last + 1, column: (lines.ends[last] ?? source.length) - (lines.starts[last] ?? 0) + 1, offset: lines.ends[last] ?? source.length },
  };
  return pre;
}

function leaf(token: Token, source: string, lines: Lines, options: MarkdownHastOptions): ElementContent[] {
  switch (token.type) {
    case 'text':
      return token.content ? [text(token.content)] : [];
    case 'softbreak':
      return options.breaks ? [element('br'), text('\n')] : [text('\n')];
    case 'hardbreak':
      return [element('br'), text('\n')];
    case 'code_inline':
      return [element('code', { dataInlineCode: '' }, [text(token.content)])];
    case 'math_inline':
      return [mathElement(token.content, false)];
    case 'math_display':
    case 'math_block':
      return [mathElement(token.content, true)];
    case 'fence': {
      // A closed fence of math is a formula; one still being written is its source.
      const last = (token.map?.[1] ?? 0) - 1;
      const closed = options.math && last > (token.map?.[0] ?? 0) && isClosedMathFence(token.info, token.markup, source.slice(lines.starts[last], lines.ends[last]));
      return closed && token.content.trim() ? [mathElement(token.content.trim(), true)] : [codeBlock(token, source, lines)];
    }
    case 'code_block':
      return [codeBlock(token, source, lines)];
    case 'hr':
      return [element('hr')];
    case 'image':
      return [element('img', { ...propertiesOf(token), alt: token.content })];
    case 'html_inline':
    case 'html_block':
      return [rawHtml(token.content)];
    default:
      // What is left is text the parser kept as it was written.
      return token.content ? [text(token.content)] : [];
  }
}

function content(tokens: readonly Token[], source: string, lines: Lines, options: MarkdownHastOptions): ElementContent[] {
  const root: ElementContent[] = [];
  const open: ElementContent[][] = [root];
  const add = (into: ElementContent[], made: ElementContent): void => {
    const before = into[into.length - 1];
    // One run of words is one text, however many pieces the parser read it in.
    if (made.type === 'text' && before?.type === 'text') before.value += made.value;
    else into.push(made);
  };
  for (const token of tokens) {
    const into = open[open.length - 1] ?? root;
    if (token.type === 'inline') {
      for (const made of content(token.children ?? [], source, lines, options)) add(into, made);
    } else if (token.nesting === 1) {
      // A tight list's paragraph is hidden: its words sit in the item itself.
      if (token.hidden) {
        open.push(into);
        continue;
      }
      const made = element(tagOf(token), propertiesOf(token));
      into.push(made);
      open.push(made.children);
    } else if (token.nesting === -1) {
      open.pop();
    } else {
      for (const made of leaf(token, source, lines, options)) add(into, made);
    }
  }
  return root;
}

const isElement = (node: ElementContent | undefined, tagName: string): node is Element => node?.type === 'element' && node.tagName === tagName;

const TASK = /^\[([ xX])\](?=[ \t]+\S)/;

/** `- [ ] words` is a task: the item gets a checkbox in place of the mark. */
function taskItem(item: Element): boolean {
  const first = item.children[0];
  const words = isElement(first, 'p') ? first.children : item.children;
  const lead = words[0];
  if (lead?.type !== 'text') return false;
  const mark = TASK.exec(lead.value);
  if (!mark) return false;
  lead.value = lead.value.slice(mark[0].length);
  words.unshift(element('input', { type: 'checkbox', checked: mark[1] !== ' ', disabled: true }));
  item.properties['className'] = ['task-list-item'];
  return true;
}

const ALERT = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(?:\n|$)/i;

/** A quote that opens with `[!NOTE]` and the like is an alert of that kind, and the mark is not its text. */
function alertQuote(quote: Element): void {
  const first = quote.children[0];
  if (!isElement(first, 'p')) return;
  const lead = first.children[0];
  if (lead?.type !== 'text') return;
  const mark = ALERT.exec(lead.value);
  if (!mark) return;
  const rest = lead.value.slice(mark[0].length);
  // The mark has its line to itself: with line breaks on, that line ends in a break.
  const broken = isElement(first.children[1], 'br');
  if (!mark[0].endsWith('\n') && first.children.length > 1 && !broken) return;
  quote.properties['dataAlert'] = (mark[1] ?? '').toLowerCase();
  if (rest) lead.value = rest;
  else first.children.splice(0, broken ? 2 : 1);
  const next = first.children[0];
  if (broken && next?.type === 'text') {
    next.value = next.value.replace(/^\n/, '');
    if (!next.value) first.children.shift();
  }
  if (first.children.length === 0) quote.children.shift();
}

function refine(nodes: Root['children']): void {
  for (const node of nodes) {
    if (node.type !== 'element') continue;
    if (node.tagName === 'pre') continue;
    if (node.tagName === 'blockquote') alertQuote(node);
    if (node.tagName === 'ul' || node.tagName === 'ol') {
      let tasks = false;
      for (const item of node.children) if (isElement(item, 'li') && taskItem(item)) tasks = true;
      if (tasks) node.properties['className'] = ['contains-task-list'];
    }
    refine(node.children);
  }
}

/** The tree an answer's Markdown draws as. */
export function markdownHast(source: string, options: MarkdownHastOptions): Root {
  const tree = joinRawHtml({ type: 'root', children: content(parser(options.math).parse(source, {}), source, linesOf(source), options) });
  refine(tree.children);
  markStandaloneImages(tree);
  rehypeHeadingIds()(tree);
  rehypeChipPunctuation()(tree);
  rehypeTextDirection()(tree);
  return tree;
}

/** The tree with nothing switched on, formulas too unless asked for: what a test reads a block's shape from. */
export const markdownTree = (source: string, options: { readonly math?: boolean } = {}): Root => markdownHast(source, { breaks: false, math: options.math === true });
