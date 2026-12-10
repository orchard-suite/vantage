// upstream: t3code apps/web/src/markdown-clipboard.ts@1dec48e1f21b92f3c1c4684824a6e67faef0f78d
/** A paste that brings links with it: the plain text, with each link written back as Markdown. */
import { autolinksBare, escapeProse, markdownAnchor } from "./clipboard-serialize.ts";

/** Restores link destinations only when the HTML and plain clipboard describe the same text. */
export function restorePastedMarkdownLinks(plain: string, html: string): string {
  if (!plain || !/<a[\s>]/i.test(html)) return plain;
  // Template contents stay inert, including resources and custom elements.
  const template = document.createElement("template");
  template.innerHTML = html;
  const fragment = template.content;
  const destinations = new Map<Node, string>();
  for (const element of fragment.querySelectorAll("script, style, [hidden]")) element.remove();
  for (const element of fragment.querySelectorAll<HTMLElement | SVGElement>("[style]")) {
    if (element.style.display === "none") element.remove();
  }
  // Visibility inherits, but a visible descendant can override a hidden ancestor.
  const invisible = new WeakSet<Element>();
  const nodes = document.createNodeIterator(
    fragment,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
  );
  for (let node = nodes.nextNode(); node; node = nodes.nextNode()) {
    const inheritsHidden = node.parentElement !== null && invisible.has(node.parentElement);
    if (node instanceof Text) {
      if (inheritsHidden) node.remove();
    } else if (node instanceof Element) {
      const visibility =
        node instanceof HTMLElement || node instanceof SVGElement ? node.style.visibility : "";
      if (
        visibility === "hidden" ||
        visibility === "collapse" ||
        (inheritsHidden && visibility !== "visible" && visibility !== "initial")
      ) {
        invisible.add(node);
      }
    }
  }
  for (const anchor of fragment.querySelectorAll("a[href]")) {
    // Linked identifiers in API docs code samples must stay literal code.
    if (anchor.closest("pre, code")) continue;
    const href = anchor.getAttribute("href")?.trim() ?? "";
    if (!/^(?:https?:\/\/|mailto:)/i.test(href)) continue;
    let url: URL;
    try {
      url = new URL(href);
    } catch {
      continue;
    }
    const label = document.createTextNode(anchor.textContent ?? "");
    anchor.replaceWith(label);
    destinations.set(label, url.href);
  }
  if (destinations.size === 0) return plain;

  // Match visible characters in order. The plain rendition owns line breaks and spacing.
  const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_TEXT);
  const characters = plain.matchAll(/\S/g);
  const parts: string[] = [];
  let resultEnd = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    let start: number | undefined;
    let end = 0;
    for (const character of (node.textContent ?? "").matchAll(/\S/g)) {
      const match = characters.next().value;
      if (match?.[0] !== character[0]) return plain;
      start ??= match.index;
      end = match.index + 1;
    }
    const href = destinations.get(node);
    if (href === undefined || start === undefined) continue;
    const label = plain.slice(start, end);
    if (autolinksBare(label, href)) continue;
    const prefix = plain.slice(resultEnd, start).replace(/(?<!\\)((?:\\\\)*)([!\\])$/, "$1\\$2");
    parts.push(
      prefix,
      label.replace(/\S(?:[^\n]*\S)?/g, (line) => markdownAnchor(escapeProse(line), href, false)),
    );
    resultEnd = end;
  }
  if (!characters.next().done || parts.length === 0) return plain;
  return parts.join("") + plain.slice(resultEnd);
}
