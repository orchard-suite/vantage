// upstream: t3code apps/web/src/markdown-clipboard.ts@7c6d78336c9655ac43953bbe0d82c0fa165269a2
/** A table in an answer, copied as CSV, as a grid of plain text for a chat, or as HTML another app can paste. */
import {
  codeFenceFor,
  escapeHtml,
  isSkippedElement,
  type MarkdownClipboardPayload,
} from "./clipboard-serialize.ts";

// The wrapper wordsHast puts on every formula it renders. The sanitizer drops
// the attribute from authored HTML.
export const MATH_SELECTOR = "[data-markdown-math]";

export function mathWrapperOf(element: Element | null): Element | null {
  return element?.closest(MATH_SELECTOR) ?? null;
}

/** A cell's text on one line, with each formula as its TeX. */
function csvCellText(cell: Element): string {
  const parts: string[] = [];
  collectHtmlCellText(cell, parts, false);
  return parts.join("").replace(/[\u0001\u0002]+/g, " ");
}

function csvCell(value: string): string {
  const normalized = value.replace(/\s+/g, " ").trim();
  return /[",\n]/.test(normalized) ? `"${normalized.replaceAll('"', '""')}"` : normalized;
}

export function serializeTableElementToCsv(table: Element): string {
  // Spanned slots stay as empty fields, so values after a span stay under their headers.
  return tableGrid(table)
    .map((row) => Array.from(row, (slot) => csvCell(slot?.text ?? "")).join(","))
    .join("\n");
}

// CJK, emoji, flags and keycaps count as two columns: close enough to East Asian Width for chat fonts.
// The ranges skip nonspacing marks that would make a narrow base look wide.
// Symbols such as ™, © and ↔ show as text, one column, unless a variation selector makes them emoji.
const WIDE_GRAPHEME =
  /\p{Emoji_Presentation}|\ufe0f|\p{Regional_Indicator}|\u20e3|[\u1100-\u115f\u2e80-\u3029\u302e-\u3098\u309b-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6\u{16fe0}-\u{16fe3}\u{16ff0}-\u{191d2}\u{1aff0}-\u{1b2fb}\u{20000}-\u{2fffd}\u{30000}-\u{3fffd}]/u;
let graphemes: Intl.Segmenter | undefined;

function monospaceWidth(text: string): number {
  graphemes ??= new Intl.Segmenter(undefined, { granularity: "grapheme" });
  let width = 0;
  for (const { segment } of graphemes.segment(text)) width += WIDE_GRAPHEME.test(segment) ? 2 : 1;
  return width;
}

function padToWidth(text: string, width: number, align: string): string {
  const gap = width - monospaceWidth(text);
  if (align === "right") return " ".repeat(gap) + text;
  if (align === "center") {
    const left = Math.floor(gap / 2);
    return " ".repeat(left) + text + " ".repeat(gap - left);
  }
  return text + " ".repeat(gap);
}

/** Each rendered row's cells by column; a spanned slot repeats its cell with empty text. */
function tableGrid(table: Element): Array<Array<{ text: string; cell: Element }>> {
  // Lay cells onto the grid the table renders, so values after a span stay under their headers.
  // As in the HTML table model, a row group bounds every rowspan and an empty row still takes a row.
  // Row groups in document order, with footers last as rendered; consecutive rows directly in
  // the table form one group.
  const groups: Element[][] = [];
  const footers: Element[][] = [];
  let looseRows: Element[] | undefined;
  for (const child of table.children) {
    if (child.tagName === "TR") {
      if (!looseRows) groups.push((looseRows = []));
      looseRows.push(child);
      continue;
    }
    looseRows = undefined;
    if (TABLE_SECTION_TAGS.has(child.tagName)) {
      const rows = [...child.children].filter((row) => row.tagName === "TR");
      (child.tagName === "TFOOT" ? footers : groups).push(rows);
    }
  }
  groups.push(...footers);
  const grid: Array<{ slots: Array<{ text: string; cell: Element }>; hasCells: boolean }> = [];
  for (const groupRows of groups) {
    const start = grid.length;
    for (const _ of groupRows) grid.push({ slots: [], hasCells: false });
    groupRows.forEach((row, offset) => {
      const gridRow = grid[start + offset]!;
      let column = 0;
      for (const cell of row.children) {
        if (cell.tagName !== "TH" && cell.tagName !== "TD") continue;
        gridRow.hasCells = true;
        while (gridRow.slots[column]) column++;
        const text = csvCellText(cell).replace(/\s+/g, " ").trim();
        const colSpan = Math.max(1, tableCellSpan(cell, "colSpan", "colspan"));
        const remaining = groupRows.length - offset;
        // rowspan="0" runs to the end of its row group.
        const rowSpan = Math.min(tableCellSpan(cell, "rowSpan", "rowspan") || remaining, remaining);
        for (let down = 0; down < rowSpan; down++) {
          for (let across = 0; across < colSpan; across++) {
            grid[start + offset + down]!.slots[column + across] = {
              text: down === 0 && across === 0 ? text : "",
              cell,
            };
          }
        }
        column += colSpan;
      }
    });
  }
  return grid.filter((gridRow) => gridRow.hasCells).map((gridRow) => gridRow.slots);
}

/**
 * Space-aligned columns for chat apps. The plain text is a code fence, which WhatsApp and
 * Slack show monospaced; rich targets (Teams, Slack) paste the HTML flavor as a code block.
 */
export function serializeTableElementForChat(table: Element): MarkdownClipboardPayload {
  const rows = tableGrid(table);
  if (rows.length === 0) return { text: "", html: "" };
  const columns = Math.max(...rows.map((gridRow) => gridRow.length));
  const texts = rows.map((gridRow) =>
    Array.from({ length: columns }, (_, column) => gridRow[column]?.text ?? ""),
  );
  const widths = Array.from({ length: columns }, (_, column) =>
    Math.max(1, ...texts.map((cells) => monospaceWidth(cells[column] ?? ""))),
  );
  const aligns = widths.map((_, column) => {
    const header = rows[0]?.[column]?.cell as HTMLElement | undefined;
    return header?.style?.textAlign || header?.getAttribute("align") || "";
  });
  const line = (cells: string[]) =>
    widths
      .map((width, column) => padToWidth(cells[column] ?? "", width, aligns[column] ?? ""))
      .join("  ")
      .trimEnd();
  const [header = [], ...body] = texts;
  const lines = [
    line(header),
    widths.map((width) => "-".repeat(width)).join("  "),
    ...body.map(line),
  ];
  const aligned = lines.join("\n");
  const fence = codeFenceFor(aligned);
  return {
    text: `${fence}\n${aligned}\n${fence}`,
    html: `<meta charset="utf-8"><pre>${escapeHtml(aligned)}</pre>`,
  };
}

const TABLE_SECTION_TAGS = new Set(["THEAD", "TBODY", "TFOOT"]);
// Elements that start a new line inside a copied cell.
const HTML_CELL_BLOCK_TAGS = new Set([
  "ARTICLE",
  "BLOCKQUOTE",
  "DETAILS",
  "DIV",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "LI",
  "OL",
  "P",
  "PRE",
  "SECTION",
  "SUMMARY",
  "TABLE",
  "TR",
  "UL",
]);

// Inline and theme-independent: mail clients and editors drop stylesheets, and a
// copy from the dark theme must still read on a white page. Header cells set their
// own text color so the light band stays readable in a dark paste target.
const HTML_TABLE_STYLE = "border-collapse:collapse";
const HTML_CELL_STYLE = "border:1px solid #d0d7de;padding:6px 12px;vertical-align:top";
const HTML_HEADER_CELL_STYLE = `${HTML_CELL_STYLE};background-color:#f6f8fa;color:#1f2328;font-weight:600`;
// Markers in collected cell text: a block edge is a soft line boundary, a break is a <br>.
const CELL_BLOCK_EDGE = "\u0001";
const CELL_LINE_BREAK = "\u0002";
// HTML's collapsible whitespace; a nonbreaking space is content.
const COLLAPSIBLE_WHITESPACE = /[ \t\n\r\f]+/g;

/** Preformatted text keeps its lines and spacing as breaks and nonbreaking spaces. */
function preformattedCellText(text: string): string {
  return text
    .replace(/\r\n?|\n/g, CELL_LINE_BREAK)
    .replaceAll("\t", "\u00a0".repeat(4))
    .replaceAll(" ", "\u00a0");
}

/** Collects a cell's text with block edges and breaks marked, and each formula as its TeX. */
function collectHtmlCellText(node: Node, parts: string[], preformatted: boolean): void {
  for (const child of node.childNodes) {
    if (child.nodeType === Node.TEXT_NODE) {
      const text = child.textContent ?? "";
      parts.push(preformatted ? preformattedCellText(text) : text);
      continue;
    }
    if (child.nodeType !== Node.ELEMENT_NODE) continue;
    const element = child as Element;
    if (isSkippedElement(element) && !element.hasAttribute("data-markdown-copy")) continue;
    if (element.hasAttribute("data-markdown-math")) {
      parts.push(element.getAttribute("data-markdown-copy")?.trim() ?? "");
      continue;
    }
    if (element.tagName === "BR") {
      parts.push(CELL_LINE_BREAK);
      continue;
    }
    if (element.tagName === "PRE") {
      const code: string[] = [];
      collectHtmlCellText(element, code, true);
      // A code block's closing newline ends the block, not a blank line.
      parts.push(CELL_BLOCK_EDGE, code.join("").replace(/\u0002$/, ""), CELL_BLOCK_EDGE);
      continue;
    }
    // Cells of a nested table stay apart on their row's line.
    const separator = element.tagName === "TD" || element.tagName === "TH" ? " " : "";
    const boundary = HTML_CELL_BLOCK_TAGS.has(element.tagName) ? CELL_BLOCK_EDGE : separator;
    parts.push(boundary);
    collectHtmlCellText(element, parts, preformatted);
    parts.push(boundary);
  }
}

/**
 * Every explicit break stays a <br>, including repeated and edge ones. Block edges
 * become one break between content, and none where a break already ends the line.
 */
function htmlCellContent(cell: Element): string {
  const parts: string[] = [];
  collectHtmlCellText(cell, parts, false);
  const tokens = parts
    .join("")
    .replace(COLLAPSIBLE_WHITESPACE, " ")
    .split(/([\u0001\u0002])/);
  let html = "";
  let atLineStart = true;
  let pendingBlockEdge = false;
  for (const token of tokens) {
    if (token === CELL_LINE_BREAK) {
      html = `${html.replace(/ +$/, "")}<br>`;
      atLineStart = true;
      pendingBlockEdge = false;
    } else if (token === CELL_BLOCK_EDGE) {
      pendingBlockEdge = true;
    } else {
      const text = atLineStart || pendingBlockEdge ? token.replace(/^ +/, "") : token;
      if (!text) continue;
      if (pendingBlockEdge && !atLineStart) html = `${html.replace(/ +$/, "")}<br>`;
      html += escapeHtml(text).replaceAll("\u00a0", "&nbsp;");
      atLineStart = false;
      pendingBlockEdge = false;
    }
  }
  return html.replace(/ +$/, "");
}

/** Physical alignment for a paste target; logical values follow the table direction. */
function htmlCellAlignment(align: string, rtl: boolean): string {
  switch (align) {
    case "left":
    case "center":
    case "right":
    case "justify":
      return align;
    case "start":
      return rtl ? "right" : "left";
    case "end":
      return rtl ? "left" : "right";
    default:
      return "";
  }
}

/** HTML's non-negative integer parsing: leading digits count, anything invalid is 1. */
function parseTableSpan(value: string | null): number {
  const span = Number.parseInt(value ?? "", 10);
  return Number.isNaN(span) || span < 0 ? 1 : span;
}

// The DOM normalizes spans; the attribute fallback covers non-DOM callers.
function tableCellSpan(
  cell: Element,
  property: "colSpan" | "rowSpan",
  attribute: "colspan" | "rowspan",
): number {
  const span = (cell as Partial<HTMLTableCellElement>)[property];
  return typeof span === "number" ? span : parseTableSpan(cell.getAttribute(attribute));
}

function htmlSpanAttributes(cell: Element): string {
  const columns = tableCellSpan(cell, "colSpan", "colspan");
  const rows = tableCellSpan(cell, "rowSpan", "rowspan");
  let attributes = columns > 1 ? ` colspan="${columns}"` : "";
  // rowspan="0" runs to the end of its section.
  if (rows !== 1) attributes += ` rowspan="${rows}"`;
  return attributes;
}

function htmlTableCell(cell: Element, rtl: boolean): string {
  const tag = cell.tagName === "TH" ? "th" : "td";
  // An absent inline style reads as "", so fall back to the align attribute on any falsy value.
  const align = (cell as HTMLElement).style?.textAlign || cell.getAttribute("align") || "";
  // Header cells default to the start side like the chat; paste targets would center them.
  const textAlign = htmlCellAlignment(align || (tag === "th" ? "start" : ""), rtl);
  const style = `${tag === "th" ? HTML_HEADER_CELL_STYLE : HTML_CELL_STYLE}${textAlign ? `;text-align:${textAlign}` : ""}`;
  // Bare text, no <p>: Word would drop its 8pt gap but switch to its web font.
  return `<${tag} style="${style}"${htmlSpanAttributes(cell)}>${htmlCellContent(cell)}</${tag}>`;
}

function htmlTableSection(tag: string, rows: ReadonlyArray<Element>, rtl: boolean): string[] {
  let hasCells = false;
  const lines = rows.map((row) => {
    const cells = [...row.children].filter(
      (cell) => cell.tagName === "TH" || cell.tagName === "TD",
    );
    const html = cells.map((cell) => htmlTableCell(cell, rtl)).join("");
    hasCells ||= cells.length > 0;
    return `    <tr>${html}</tr>`;
  });
  return hasCells ? [`  <${tag}>`, ...lines, `  </${tag}>`] : [];
}

/**
 * Inline-styled `<table>` markup without app chrome, so rich paste targets get a table.
 * Sections, header cells, spans, line breaks, direction, and alignment follow the source.
 * Cell content is text: inline formatting and link targets are not copied.
 */
export function serializeTableElementToHtml(table: Element): string {
  const direction = table.getAttribute("dir");
  const rtl =
    direction === "rtl" ||
    (direction !== "ltr" &&
      table.ownerDocument?.defaultView?.getComputedStyle(table).direction === "rtl");
  const lines: string[] = [];
  let looseRows: Element[] = [];
  const flushLooseRows = () => {
    lines.push(...htmlTableSection("tbody", looseRows, rtl));
    looseRows = [];
  };
  for (const child of table.children) {
    if (child.tagName === "TR") {
      looseRows.push(child);
      continue;
    }
    if (!TABLE_SECTION_TAGS.has(child.tagName)) continue;
    flushLooseRows();
    const rows = [...child.children].filter((row) => row.tagName === "TR");
    lines.push(...htmlTableSection(child.tagName.toLowerCase(), rows, rtl));
  }
  flushLooseRows();
  const open = `<table dir="${rtl ? "rtl" : "ltr"}" style="${HTML_TABLE_STYLE}">`;
  return lines.length > 0 ? [open, ...lines, "</table>"].join("\n") : "";
}
