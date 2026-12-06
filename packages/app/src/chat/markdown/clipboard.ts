// upstream: t3code markdown.clipboard@67bcb9f534a8b47e70216b15a085c615296f94b3
// upstream: t3code apps/web/src/markdown-clipboard.ts@67bcb9f534a8b47e70216b15a085c615296f94b3
/** What a copy of a selection inside an answer puts on the clipboard: its Markdown as text, and clean HTML. */
import {
  ALERT_ATTRIBUTE,
  LIST_ITEM_CHECKBOX,
  SANITIZED_HTML_SELECTOR,
  isSkippedElement,
  numberedListItems,
  serializeRenderedMarkdownFragment,
  type MarkdownClipboardPayload,
} from "./clipboard-serialize.ts";
import { MATH_SELECTOR, mathWrapperOf } from "./clipboard-tables.ts";

function mermaidSourceHtml(source: string) {
  const pre = document.createElement("pre");
  const code = document.createElement("code");
  code.textContent = source.trim();
  pre.appendChild(code);
  return pre;
}

function mathSourceElement(wrapper: Element): Element {
  const code = document.createElement("code");
  code.textContent = wrapper.getAttribute("data-markdown-copy")?.trim() ?? "";
  if (wrapper.getAttribute("data-markdown-math") !== "display") return code;
  const pre = document.createElement("pre");
  pre.append(code);
  return pre;
}

function sanitizedHtmlFrom(container: Element): string {
  for (const diagram of container.querySelectorAll("[data-markdown-mermaid]")) {
    const source = diagram.getAttribute("data-markdown-copy");
    if (source !== null) diagram.replaceChildren(mermaidSourceHtml(source));
  }
  for (const wrapper of container.querySelectorAll(MATH_SELECTOR)) {
    wrapper.replaceWith(mathSourceElement(wrapper));
  }
  for (const node of container.querySelectorAll(SANITIZED_HTML_SELECTOR)) {
    if (
      node.classList.contains("chat-markdown-file-link") ||
      node.closest(".chat-markdown-file-link")
    ) {
      if (node.getAttribute("aria-hidden") === "true" || node.localName === "svg") {
        node.remove();
      }
      continue;
    }
    node.remove();
  }
  return `<meta charset="utf-8">${container.innerHTML}`;
}

const TABLE_CONTAINERS = new Set(["TABLE", "THEAD", "TBODY", "TFOOT", "TR"]);

function isList(node: Node): node is HTMLOListElement | HTMLUListElement {
  return node instanceof Element && (node.tagName === "OL" || node.tagName === "UL");
}

function enclosingWrappers(node: Node): Element[] {
  if (isList(node)) return [node];
  if (!(node instanceof Element) || !TABLE_CONTAINERS.has(node.tagName)) return [];
  const wrappers: Element[] = [];
  for (let current: Element | null = node; current; current = current.parentElement) {
    if (!TABLE_CONTAINERS.has(current.tagName)) return [];
    wrappers.push(current);
    if (current.tagName === "TABLE") return wrappers;
  }
  return [];
}

const hasTableContent = (element: Element): boolean =>
  Boolean(element.textContent?.trim()) ||
  element.querySelector("img, [data-markdown-copy], input") !== null;

// An endpoint can clone empty item or table wrappers at any nesting depth.
function emptyListBoundary(
  ancestor: Node,
  node: Node,
  offset: number,
  side: "start" | "end",
): Element | null {
  const next = (node: Node) => (side === "start" ? node.nextSibling : node.previousSibling);
  if (node instanceof Text && offset !== (side === "start" ? node.length : 0)) return null;

  let boundary: Element | null = null;
  let remaining = node.childNodes[side === "start" ? offset : offset - 1] ?? null;
  while (node !== ancestor && node.parentNode) {
    for (let sibling = remaining; sibling; sibling = next(sibling)) {
      if (sibling instanceof Text && !sibling.data.trim()) continue;
      if (
        sibling instanceof Element &&
        isSkippedElement(sibling) &&
        !sibling.hasAttribute("data-markdown-copy") &&
        !sibling.hasAttribute("data-markdown-details")
      ) {
        continue;
      }
      return boundary;
    }
    if (node instanceof Element && node.tagName === "LI" && isList(node.parentNode)) {
      boundary = node;
    } else if (boundary && isList(node)) {
      boundary = node;
    } else if (
      node instanceof Element &&
      ((node.tagName === "TD" || node.tagName === "TH") && node.parentElement?.tagName === "TR"
        ? hasTableContent(node)
        : TABLE_CONTAINERS.has(node.tagName) && (boundary !== null || hasTableContent(node)))
    ) {
      boundary = node;
    }
    remaining = next(node);
    node = node.parentNode;
  }
  return boundary;
}

/** Clones the selection and restores enclosing list markers and table wrappers. */
function cloneWithListMarkers(range: Range, container: Element): void {
  const originalAncestor = range.commonAncestorContainer;
  const start = emptyListBoundary(
    originalAncestor,
    range.startContainer,
    range.startOffset,
    "start",
  );
  const end = emptyListBoundary(originalAncestor, range.endContainer, range.endOffset, "end");
  if (start || end) {
    range = range.cloneRange();
    if (start) range.setStartAfter(start);
    if (end) range.setEndBefore(end);
  }
  const ancestor = range.commonAncestorContainer;
  const wrappers = enclosingWrappers(ancestor);
  container.appendChild(range.cloneContents());
  // Items or table rows copied within one container clone without their enclosing wrapper tags.
  for (const wrapper of wrappers) {
    const copy = wrapper.cloneNode(false) as Element;
    copy.append(...container.childNodes);
    container.replaceChildren(copy);
  }
  // The start's ancestors below the cloned top clone as the fragment's first-child chain.
  const top = wrappers.at(-1)?.parentNode ?? ancestor;
  const chain: Node[] = [];
  for (let node: Node | null = range.startContainer; node && node !== top; node = node.parentNode) {
    chain.unshift(node);
  }
  let clone: Node | null = container;
  // A row copied from mid-row lacks its earlier cells; padding waits so the chain walk stays intact.
  const rowPadding: Array<[Element, Element]> = [];
  for (const [depth, source] of chain.entries()) {
    clone = clone?.firstChild ?? null;
    if (!(clone instanceof Element) || !(source instanceof Element)) continue;
    const firstCopied = chain[depth + 1] ?? source.childNodes[range.startOffset];
    if (source.tagName === "TR" && firstCopied instanceof Element) {
      rowPadding.push([clone, firstCopied]);
    }
    if (source.tagName === "LI" && clone.tagName === "LI") {
      const checkbox = source.querySelector(LIST_ITEM_CHECKBOX);
      if (checkbox && !clone.querySelector(LIST_ITEM_CHECKBOX)) {
        // Keep the first-child chain intact for nested items.
        clone.append(checkbox.cloneNode(false));
      }
      continue;
    }
    if (source.tagName !== "OL" || !firstCopied) continue;
    const shown = numberedListItems(source).find(
      ({ item }) =>
        item === firstCopied ||
        firstCopied.compareDocumentPosition(item) & Node.DOCUMENT_POSITION_FOLLOWING,
    );
    const cloned = numberedListItems(clone)[0];
    if (shown && cloned && shown.number !== cloned.number) {
      clone.setAttribute("start", String(shown.number));
    }
  }
  for (const [row, firstCell] of rowPadding) {
    const table = row.closest("table");
    if (!table || table.querySelectorAll(":scope > tr, :scope > * > tr").length < 2) continue;
    for (let cell = firstCell.previousElementSibling; cell; cell = cell.previousElementSibling) {
      row.prepend(cell.cloneNode(false));
    }
  }
  if (wrappers.at(-1)?.tagName === "TABLE") {
    const cells = container.querySelectorAll("th, td");
    if (cells.length === 1) container.replaceChildren(...cells[0]!.childNodes);
  }
}

export function chatMarkdownClipboardPayload(
  selection: Selection,
): MarkdownClipboardPayload | null {
  const texts: string[] = [];
  const htmls: string[] = [];
  for (let index = 0; index < selection.rangeCount; index += 1) {
    const range = selection.getRangeAt(index);
    if (range.collapsed) continue;
    const container = document.createElement("div");
    cloneWithListMarkers(range, container);
    // The indentation typed at a line start only shows; pasted, it would turn lines into code.
    for (const indentation of container.querySelectorAll("[data-leading-whitespace]")) {
      indentation.remove();
    }
    const ancestor = range.commonAncestorContainer;
    const ancestorElement =
      ancestor.nodeType === Node.ELEMENT_NODE ? (ancestor as Element) : ancestor.parentElement;
    const diagramSource = ancestorElement
      ?.closest("[data-markdown-mermaid]")
      ?.getAttribute("data-markdown-copy");
    if (diagramSource != null) {
      const text = diagramSource.trim();
      if (!text) continue;
      texts.push(text);
      container.replaceChildren(mermaidSourceHtml(diagramSource));
      htmls.push(sanitizedHtmlFrom(container));
      continue;
    }
    // A range inside a formula would clone only KaTeX's glyphs, not the wrapper holding the TeX.
    const math = mathWrapperOf(ancestorElement);
    if (math) {
      texts.push(math.getAttribute("data-markdown-copy")?.trim() ?? "");
      htmls.push(`<meta charset="utf-8">${mathSourceElement(math).outerHTML}`);
      continue;
    }
    // A range inside one code element clones only its text, which would otherwise be escaped as prose.
    if (ancestorElement?.closest("pre, code")) {
      const text = range.toString();
      if (text) {
        texts.push(text);
        htmls.push(sanitizedHtmlFrom(container));
      }
      continue;
    }
    // A range spanning exactly one callout's text clones its contents but not the callout.
    const callout = ancestorElement?.closest(`[${ALERT_ATTRIBUTE}]`);
    if (callout && range.toString().trim() === (callout.textContent ?? "").trim()) {
      const wrapper = callout.cloneNode(false) as Element;
      wrapper.append(...container.childNodes);
      container.replaceChildren(wrapper);
    }
    const text = serializeRenderedMarkdownFragment(container);
    if (!text) continue;
    texts.push(text);
    htmls.push(sanitizedHtmlFrom(container));
  }
  if (texts.length === 0) return null;
  return { text: texts.join("\n\n"), html: htmls.join("") };
}
