/** Keeps a keyboard reader's place through a draw that replaces everything in the body. */

/** What puts the focus back after the draw: on the same item's bar or chip, or the button that brings in earlier work; none when the body did not hold it. */
export function keepFocus(body: HTMLElement): (() => void) | undefined {
  const on = document.activeElement;
  if (!(on instanceof HTMLElement) || !body.contains(on)) return undefined;
  const { key, earlier } = on.dataset;
  const at = key ? `[data-key="${CSS.escape(key)}"]` : earlier ? `[data-earlier="${CSS.escape(earlier)}"]` : undefined;
  return at ? () => body.querySelector<HTMLElement>(at)?.focus({ preventScroll: true }) : undefined;
}
