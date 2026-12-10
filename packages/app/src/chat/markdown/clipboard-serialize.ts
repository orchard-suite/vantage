// upstream: t3code markdown.clipboard@1dec48e1f21b92f3c1c4684824a6e67faef0f78d
/**
 * A rendered answer, read back as the Markdown that draws it: what a copy
 * of a selection puts on the clipboard as plain text.
 */

// A drive path that has not reached whitespace yet: `C:`, `C:\Users\me`, `C:/work`.
const UNFINISHED_DRIVE_PATH = /(?:^|\W)[A-Za-z]:(?:[\\/]\S*)?$/;

function parseUrl(value: string, base?: string): URL | null {
  try {
    return new URL(value, base);
  } catch {
    return null;
  }
}

const SKIPPED_TAGS = new Set(["BUTTON", "INPUT", "SCRIPT", "STYLE", "TEMPLATE"]);
const SKIPPED_CLASS_NAMES = ["select-none", "sr-only"];
/** The answer's own chrome, such as a code block's label: never part of what a person copies or quotes. */
export const MARKDOWN_CHROME_SELECTOR = SKIPPED_CLASS_NAMES.map((className) => `.${className}`).join(", ");
export const SANITIZED_HTML_SELECTOR = [
  "button",
  "input",
  "script",
  "style",
  "svg",
  '[aria-hidden="true"]',
  MARKDOWN_CHROME_SELECTOR,
].join(", ");

export const ALERT_ATTRIBUTE = "data-markdown-alert";
const ALERT_LABEL = "data-markdown-alert-label";
export const LIST_ITEM_CHECKBOX = ':scope > input[type="checkbox"], :scope > p > input[type="checkbox"]';

export interface MarkdownClipboardPayload {
  text: string;
  html: string;
}

export function isSkippedElement(element: Element): boolean {
  if (SKIPPED_TAGS.has(element.tagName) || element.localName === "svg") return true;
  if (element.getAttribute("aria-hidden") === "true") return true;
  return SKIPPED_CLASS_NAMES.some((className) => element.classList.contains(className));
}

function wrapInlineMarker(content: string, marker: string): string {
  const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(content);
  const core = match?.[2] ?? "";
  if (!core) return content;
  return `${match?.[1] ?? ""}${marker}${core}${marker}${match?.[3] ?? ""}`;
}

// Highlighter spans or newlines identify block code even when its pre wrapper was not copied.
function isBlockCodeElement(element: Element, content: string): boolean {
  if (content.includes("\n")) return true;
  for (const child of element.childNodes) {
    if (child.nodeType === Node.ELEMENT_NODE && (child as Element).classList.contains("line")) {
      return true;
    }
  }
  return false;
}

function wrapInlineCode(code: string): string {
  const longestRun = [...(code.match(/`+/g) ?? [])].reduce(
    (max, run) => Math.max(max, run.length),
    0,
  );
  const fence = "`".repeat(Math.max(1, longestRun + (longestRun > 0 ? 1 : 0)));
  // CommonMark strips one edge space from content that has both and isn't all spaces.
  const spaceEdges = code.startsWith(" ") && code.endsWith(" ") && /[^ ]/.test(code);
  const pad = spaceEdges || code.startsWith("`") || code.endsWith("`") ? " " : "";
  return `${fence}${pad}${code}${pad}${fence}`;
}

export function codeFenceFor(code: string): string {
  const longestRun = [...(code.match(/`{3,}/g) ?? [])].reduce(
    (max, run) => Math.max(max, run.length),
    0,
  );
  return "`".repeat(Math.max(3, longestRun + 1));
}

export function serializeCodeBlockToMarkdown(source: string, language: string | null): string {
  const code = source.replace(/\n$/, "");
  const fence = codeFenceFor(code);
  return `${fence}${language ?? ""}\n${code}\n${fence}\n\n`;
}

// Brackets copied code so tidyMarkdown leaves its whitespace alone. Code is
// copied as shown, without fences; DOM text from rendered markdown carries no NUL.
export const CODE_BOUNDARY = "\u0000";
// An empty code part before a marker the serializer writes keeps escapeBlockStarts off it.
const BLOCK_GUARD = `${CODE_BOUNDARY}${CODE_BOUNDARY}`;
// CommonMark/GFM block starts: headings, quotes, lists, rules, setext, fences, table delimiters.
// Deeper indentation is indented code or a continuation line, where a backslash would show.
const BLOCK_START =
  /\u0000[\s\S]*?\u0000|^( {0,3})(?![ \t])(?:((?:\*[ \t]*){3,}$|(?:_[ \t]*){3,}$|~{3,})|\d{1,9}(?=[.)](?:[ \t]|$))|(?=#{1,6}(?:[ \t]|$)|>|[-+*](?:[ \t]|$)|=+[ \t]*$|(?:-[ \t]*){2,}$|(?:\|[ \t]*)?:?-+:?[ \t]*(?:\|[ \t]*:?-+:?[ \t]*)*(?:\|[ \t]*)?$))/gm;
const escapeBlockStart = (match: string, indent?: string, rule?: string) => {
  if (indent === undefined) return match;
  return rule ? `${indent}${rule.replace(/[*_~]/g, "\\$&")}` : `${match}\\`;
};
const escapeBlockStarts = (text: string) => text.replace(BLOCK_START, escapeBlockStart);
const protectVerbatim = (text: string) =>
  text ? CODE_BOUNDARY + text.replace(/(?<!\n)\n*$/, `${CODE_BOUNDARY}$&`) : "";

function verbatimBlock(code: string): string {
  return `${CODE_BOUNDARY}${code}${CODE_BOUNDARY}\n\n`;
}

// Odd parts are code and keep their markers, so outer passes still skip them.
function outsideCode(markdown: string, tidy: (prose: string) => string): string {
  return markdown
    .split(CODE_BOUNDARY)
    .map((part, index) =>
      index % 2 === 1 ? `${CODE_BOUNDARY}${part}${CODE_BOUNDARY}` : tidy(part),
    )
    .join("");
}

function serializeCodeBlock(pre: Element): string {
  return verbatimBlock((pre.textContent ?? "").replace(/\n$/, ""));
}

function serializeTableCell(cell: Element): string {
  return serializeChildren(cell, true).replace(/\n+/g, " ").trim();
}

function tableSeparatorFor(headerCells: Element[]): string {
  const markers = headerCells.map((cell) => {
    const align = (cell as HTMLElement).style?.textAlign ?? cell.getAttribute("align") ?? "";
    if (align === "center") return ":---:";
    if (align === "right") return "---:";
    return "---";
  });
  return `| ${markers.join(" | ")} |`;
}

// Footers render after the body even when the source puts them first.
function tableRows(table: Element): Element[] {
  return [
    ...table.querySelectorAll(":scope > thead > tr, :scope > tbody > tr, :scope > tr"),
    ...table.querySelectorAll(":scope > tfoot > tr"),
  ];
}

function serializeTable(table: Element): string {
  const rows = tableRows(table);
  if (rows.length === 0) return "";
  const lines: string[] = [];
  let emittedSeparator = false;
  for (const row of rows) {
    const cells = [...row.children].filter(
      (cell) => cell.tagName === "TH" || cell.tagName === "TD",
    );
    if (cells.length === 0) continue;
    lines.push(`| ${cells.map((cell) => serializeTableCell(cell)).join(" | ")} |`);
    if (!emittedSeparator) {
      lines.push(tableSeparatorFor(cells));
      emittedSeparator = true;
    }
  }
  return `${BLOCK_GUARD}${lines.join(`\n${BLOCK_GUARD}`)}\n\n`;
}

function serializeListItem(
  item: Element,
  ordered: boolean,
  index: number,
  inTableCell: boolean,
): string {
  const checkbox = item.querySelector<HTMLInputElement>(LIST_ITEM_CHECKBOX);
  const task = checkbox ? `[${checkbox.checked ? "x" : " "}] ` : "";
  const bullet = ordered ? `${index}. ` : "- ";
  const marker = `${bullet}${task}`;
  let content = outsideCode(serializeChildren(item, inTableCell), (prose) =>
    prose.replace(/\n{3,}/g, "\n\n"),
  ).trim();
  if (!inTableCell) content = escapeBlockStarts(content);
  if (!item.querySelector(":scope > p")) {
    content = outsideCode(content, (prose) => prose.replace(/\n{2,}/g, "\n"));
  }
  // Continuations align after the bullet; task boxes belong to the item text.
  const continuationIndent = " ".repeat(bullet.length);
  const [first = "", ...rest] = content.split("\n");
  return [
    `${BLOCK_GUARD}${marker}${first}`,
    ...rest.map((line) => (line.length > 0 ? `${continuationIndent}${line}` : line)),
  ].join("\n");
}

/** A list's items with the numbers an ordered list shows: from `start`, reset by each `value`. */
export function numberedListItems(list: Element): { item: Element; number: number }[] {
  const start = Number.parseInt(list.getAttribute("start") ?? "1", 10);
  let next = Number.isNaN(start) ? 1 : start;
  return [...list.children]
    .filter((child) => child.tagName === "LI")
    .map((item) => {
      const value = Number.parseInt(item.getAttribute("value") ?? "", 10);
      if (!Number.isNaN(value)) next = value;
      return { item, number: next++ };
    });
}

function serializeList(list: Element, ordered: boolean, inTableCell: boolean): string {
  const items = numberedListItems(list);
  if (items.length === 0) return "";
  // CommonMark markers stop at nine digits and only the first sets the numbering, so items
  // counted on from a valid marker stay at the limit instead of turning into paragraph text.
  let cap = Infinity;
  return `${items
    .map(({ item, number }, index) => {
      if (index === 0 || item.hasAttribute("value")) {
        cap = number <= 999_999_999 ? 999_999_999 : Infinity;
        return serializeListItem(item, ordered, number, inTableCell);
      }
      return serializeListItem(item, ordered, Math.min(number, cap), inTableCell);
    })
    .join("\n")}\n\n`;
}

function serializeQuoteBody(quote: Element, inTableCell: boolean): string {
  let content = "";
  for (const child of quote.childNodes) {
    // A callout's rendered label stands for the marker its serializer writes.
    if (child.nodeType === Node.ELEMENT_NODE && (child as Element).hasAttribute(ALERT_LABEL)) {
      continue;
    }
    content += serializeNode(child, inTableCell);
  }
  if (!inTableCell) content = escapeBlockStarts(content);
  return outsideCode(content, (prose) => prose.replace(/\n{3,}/g, "\n\n")).trim();
}

function serializeBlockquote(quote: Element, inTableCell: boolean, marker = ""): string {
  const body = serializeQuoteBody(quote, inTableCell);
  const content = marker && body ? `${marker}\n${body}` : marker || body;
  if (!content) return "";
  const quoted = content
    .split("\n")
    .map((line) => (line.length > 0 ? `${BLOCK_GUARD}> ${line}` : `${BLOCK_GUARD}>`))
    .join("\n");
  return `${quoted}\n\n`;
}

function serializeInsight(insight: Element, inTableCell: boolean): string {
  const body = serializeQuoteBody(insight, inTableCell);
  // oxlint-disable-next-line t3code/no-untranslated-copy -- markdown written to the clipboard
  return `★ Insight ${"─".repeat(37)}\n${body ? `${body}\n` : ""}${"─".repeat(49)}\n\n`;
}

function serializeDetails(details: Element): string {
  const summary =
    details.querySelector(":scope > [data-markdown-details-summary]")?.textContent?.trim() ??
    "Details";
  const contentNode = details.querySelector(":scope > * [data-markdown-details-content]");
  const content = contentNode ? serializeChildren(contentNode).trim() : "";
  const open = details.getAttribute("data-markdown-details-open") === "true" ? " open" : "";
  return `<details${open}>\n<summary>${escapeHtml(summary)}</summary>${content ? `\n\n${content}` : ""}\n</details>\n\n`;
}

// Prose that would read as inline Markdown once pasted back: a backslash before punctuation,
// backticks, opening brackets, tag or autolink starts, character references, and emphasis or
// strikethrough runs (user remark-gfm sets singleTilde: false). A closing bracket stays bare:
// `\[…\]` would read as display math.
const INLINE_MARKDOWN =
  /\\(?=[!-/:-@[-`{-~\n]|$)|[`[]|<(?=[A-Za-z/!?])|&(?=#?[A-Za-z0-9]+;)|\*+|_+|~{2,}/g;
const ESCAPED_PUNCTUATION = /\\([!-/:-@[-`{-~])/g;

/** Where a word's unfinished drive path starts, after which backslashes and brackets read literally. */
function driveStartOf(word: string): number {
  // Check each word once; testing every escape's growing prefix would be quadratic.
  const drive = UNFINISHED_DRIVE_PATH.exec(word);
  return drive ? drive.index + drive[0].search(/[A-Za-z]/) + 2 : Infinity;
}

/** Escapes rendered prose so it parses back to the same text, leaving runs that cannot open or close. */
export function escapeProse(text: string): string {
  return text.replace(/\S+/g, (word, wordOffset: number) => {
    const driveStart = driveStartOf(word);
    return word.replace(INLINE_MARKDOWN, (match: string, offset: number) => {
      if (offset >= driveStart) return match;
      const before = text[wordOffset + offset - 1];
      const after = text[wordOffset + offset + match.length];
      if (match === "\\" && after !== undefined && /[^\S\n]/.test(after)) return match;
      // A text node's edge may touch another node's markers, so it counts as neither.
      const between = (pattern: RegExp) =>
        before !== undefined && after !== undefined && pattern.test(before) && pattern.test(after);
      if (/[*_~]/.test(match[0]!) && between(/\s/)) return match;
      if (match[0] === "_" && between(/[\p{L}\p{N}]/u)) return match;
      return match.replace(/[\s\S]/g, "\\$&");
    });
  });
}

const sameWebUrl = (label: string, href: string) =>
  /^https?:\/\/[^\s\p{C}<>`"\\]+(?<![?!.,:*_~';)])$/iu.test(label) &&
  parseUrl(label)?.href === (parseUrl(href)?.href ?? null);
export const autolinksBare = (label: string, href: string) =>
  /^https?:/i.test(href) ? sameWebUrl(label, href) : label === href;

export function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function markdownAnchor(label: string, href: string, inTableCell: boolean): string {
  const destination = escapeTablePipes(
    href.replace(/[\\()]/g, "\\$&").replaceAll("&", "&amp;"),
    inTableCell,
  );
  // Prose leaves `]` bare, but inside a label it would end the label. A drive path ends before
  // an escaped `]`; right after a bare drive (`C:]`) the escape would read as the path's slash.
  const text = outsideCode(label, (prose) =>
    prose.replace(/(?<!\\)((?:\\\\)*)\]/g, (_match: string, before: string, offset: number) =>
      before === "" && /(?:^|\W)[A-Za-z]:$/.test(prose.slice(Math.max(0, offset - 3), offset)) ? "&#93;" : `${before}\\]`,
    ),
  );
  return `[${text}](${destination})`;
}

function serializeAnchor(anchor: Element, inTableCell: boolean): string {
  const markdownCopy = anchor.getAttribute("data-markdown-copy");
  if (markdownCopy !== null) return escapeTablePipes(markdownCopy, inTableCell);
  const content = serializeChildren(anchor, inTableCell);
  const href = anchor.getAttribute("href") ?? "";
  if (!/^(?:https?:\/\/|mailto:)/i.test(href)) return content;
  const label = content.trim();
  if (!label) return content;
  // Markdown keeps spaces inside a label, so a padded link pastes back as it rendered.
  if (label !== content) return markdownAnchor(content, href, inTableCell);
  // The label arrives escaped; a bare address goes out as shown, since GFM links it again.
  const shown = label.replace(ESCAPED_PUNCTUATION, "$1");
  const bare = !/&#?[A-Za-z0-9]+;/.test(href) && autolinksBare(shown, href);
  if (bare) return escapeTablePipes(shown, inTableCell);
  // GFM autolinks a bare address only when it fits this shape.
  if (href === `mailto:${shown}` && /^[\w.+-]+@[\w-]+(?:\.[\w-]+)+(?<=[a-zA-Z])$/.test(shown))
    return shown;
  return markdownAnchor(label, href, inTableCell);
}

/**
 * GFM splits a table row at every unescaped pipe, but its math-aware parsing
 * keeps a formula's pipes in the cell, so formula source is copied unescaped.
 */
function escapeTablePipes(text: string, inTableCell: boolean): string {
  return inTableCell ? text.replaceAll("|", "\\|") : text;
}

function serializeChildren(node: Node, inTableCell = false): string {
  let out = "";
  for (const child of node.childNodes) {
    const next = serializeNode(child, inTableCell);
    // Text ending in an unescaped `!` would turn a following link into an image.
    if (next.startsWith("[") && out.endsWith("!")) {
      let backslashes = 0;
      while (out[out.length - 2 - backslashes] === "\\") backslashes += 1;
      if (backslashes % 2 === 0) out = out.slice(0, -1) + "\\!";
    }
    out += next;
  }
  return out;
}

function serializeNode(node: Node, inTableCell = false): string {
  if (node.nodeType === Node.TEXT_NODE) {
    let text = node.textContent ?? "";
    // A <br> already wrote the line ending that follows it.
    if (node.previousSibling?.nodeName === "BR") text = text.replace(/^\n/, "");
    if (text.includes("\n") && text.trim().length === 0) return "\n";
    return escapeTablePipes(escapeProse(text), inTableCell);
  }
  if (node.nodeType !== Node.ELEMENT_NODE) return "";
  const element = node as Element;
  if (element.hasAttribute("data-markdown-details")) {
    return escapeTablePipes(serializeDetails(element), inTableCell);
  }
  const markdownCopy = element.getAttribute("data-markdown-copy");
  if (markdownCopy !== null) {
    // A diagram copies as its fenced source, which is code too.
    if (element.hasAttribute("data-markdown-mermaid")) {
      return verbatimBlock(escapeTablePipes(markdownCopy.trimEnd(), inTableCell));
    }
    const copy = element.hasAttribute("data-markdown-math")
      ? markdownCopy
      : escapeTablePipes(markdownCopy, inTableCell);
    return protectVerbatim(copy);
  }
  if (isSkippedElement(element)) return "";
  const alert = element.getAttribute(ALERT_ATTRIBUTE);
  if (alert === "insight") return serializeInsight(element, inTableCell);
  if (alert !== null) return serializeBlockquote(element, inTableCell, `[!${alert.toUpperCase()}]`);

  const headingLevel = /^H([1-6])$/.exec(element.tagName)?.[1];
  if (headingLevel) {
    // An ATX heading is one line. Setext would keep the breaks, but the composer
    // reads a `---` underline as a rule, and the underline would absorb list text above it.
    const content = serializeChildren(element, inTableCell)
      .trim()
      .replace(/[ \t]*\n[ \t]*/g, " ")
      .replace(/(^|[ \t])(#+)$/, "$1\\$2");
    return `${BLOCK_GUARD}${"#".repeat(Number(headingLevel))} ${content}\n\n`;
  }

  switch (element.tagName) {
    case "BR":
      return "\n";
    case "HR":
      return `${BLOCK_GUARD}---\n\n`;
    case "P":
      return `${serializeChildren(element, inTableCell).trim()}\n\n`;
    case "PRE":
      return escapeTablePipes(serializeCodeBlock(element), inTableCell);
    case "CODE": {
      const content = escapeTablePipes(element.textContent ?? "", inTableCell);
      if (!content) return "";
      const code = isBlockCodeElement(element, content) ? content : wrapInlineCode(content);
      return protectVerbatim(code);
    }
    case "STRONG":
    case "B":
      return wrapInlineMarker(serializeChildren(element, inTableCell), "**");
    case "EM":
    case "I":
      return wrapInlineMarker(serializeChildren(element, inTableCell), "*");
    case "DEL":
    case "S":
      return wrapInlineMarker(serializeChildren(element, inTableCell), "~~");
    case "A":
      return serializeAnchor(element, inTableCell);
    case "IMG": {
      const alt = escapeTablePipes(element.getAttribute("alt") ?? "", inTableCell);
      const src = escapeTablePipes(element.getAttribute("src") ?? "", inTableCell);
      return alt && src ? `![${alt}](${src})` : "";
    }
    case "UL":
      return serializeList(element, false, inTableCell);
    case "OL":
      return serializeList(element, true, inTableCell);
    case "BLOCKQUOTE":
      return serializeBlockquote(element, inTableCell);
    case "TABLE":
      return escapeTablePipes(serializeTable(element), inTableCell);
    case "DIV":
    case "SECTION":
    case "ARTICLE": {
      const content = serializeChildren(element, inTableCell);
      return content && !content.endsWith("\n") ? `${content}\n` : content;
    }
    default:
      return serializeChildren(element, inTableCell);
  }
}

interface SoleCodeBlockScan {
  pre: Element | null;
  other: boolean;
}

function scanForSoleCodeBlock(node: Node, scan: SoleCodeBlockScan): void {
  for (const child of node.childNodes) {
    if (scan.other) return;
    if (child.nodeType === Node.TEXT_NODE) {
      if ((child.textContent ?? "").trim().length > 0) scan.other = true;
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const element = child as Element;
    // Explicit markdown still counts on skipped tags such as file-chip buttons.
    if (element.hasAttribute("data-markdown-details")) {
      scan.other = true;
      continue;
    }
    const markdownCopy = element.getAttribute("data-markdown-copy");
    if (markdownCopy !== null) {
      if (markdownCopy.trim().length > 0) scan.other = true;
      continue;
    }
    if (isSkippedElement(element)) continue;
    if (element.tagName === "PRE") {
      if (scan.pre) scan.other = true;
      else scan.pre = element;
      continue;
    }
    if (element.tagName === "IMG" || element.tagName === "HR") {
      scan.other = true;
      continue;
    }
    if (element.tagName === "LI") {
      const preBeforeItem = scan.pre;
      scanForSoleCodeBlock(element, scan);
      if (!scan.other && scan.pre === preBeforeItem) scan.other = true;
      continue;
    }
    scanForSoleCodeBlock(element, scan);
  }
}

// Selecting a block's final newline pulls in its closing pre even when only code was highlighted.
function soleCodeBlock(container: Node): Element | null {
  const scan: SoleCodeBlockScan = { pre: null, other: false };
  scanForSoleCodeBlock(container, scan);
  return scan.other ? null : scan.pre;
}

function tidyMarkdown(markdown: string): string {
  // Odd parts are code, kept verbatim, so a selection that starts or ends inside
  // code keeps that code's leading and trailing whitespace.
  const parts = escapeBlockStarts(markdown).split(CODE_BOUNDARY);
  const last = parts.length - 1;
  return parts
    .map((part, index) => {
      if (index % 2 === 1) return part;
      let prose = part.replace(/[ \t]+(?=\n)/g, "").replace(/\n{3,}/g, "\n\n");
      if (index === 0) prose = prose.trimStart();
      if (index === last) prose = prose.trimEnd();
      return prose;
    })
    .join("");
}

export function serializeRenderedMarkdownFragment(container: Node): string {
  const codeBlock = soleCodeBlock(container);
  if (codeBlock) return (codeBlock.textContent ?? "").replace(/\n$/, "");
  return tidyMarkdown(serializeChildren(container));
}

export function serializeTableElementToMarkdown(table: Element): string {
  // Raw HTML can put a pre in a cell; with no tidy pass here, drop its markers.
  return serializeTable(table).replaceAll(CODE_BOUNDARY, "").trim();
}