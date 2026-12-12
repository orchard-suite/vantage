/**
 * A goals view on a document (VAN-5054): the goal tree of one cut of the
 * Goals place, drawn by the hub for the reader who asks, at the width the
 * pane has and in the theme the reader wears. A goal's words open it. It
 * is read again when the pane changes width or the theme changes.
 */
import { h } from './dom.ts';

/** How long a width holds before the tree is read for it, so a window being dragged asks once. */
const SETTLE_MS = 120;

export interface GoalsAsk {
  readonly cut?: string;
  readonly year?: number;
}

export class GoalsSurface {
  readonly el: HTMLElement;
  private readonly tree: HTMLElement;
  /** What the picture on show was read for: its width and theme. */
  private drawn = '';
  private wait: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly api: string,
    title: string,
    private readonly ask: GoalsAsk,
  ) {
    this.el = h('div', 'v-goals');
    const head = h('div', 'v-goals-head');
    head.appendChild(h('h2', undefined, title));
    const open = h('a', undefined, 'Open in Goals');
    open.href = `/goals${this.query({}) ? `?${this.query({})}` : ''}`;
    head.appendChild(open);
    this.tree = h('div', 'v-goals-tree');
    this.tree.setAttribute('role', 'img');
    this.tree.setAttribute('aria-label', `${title}: the top goals at the head, each goal under the goals it is part of`);
    this.el.append(head, this.tree);
    const again = (): void => {
      clearTimeout(this.wait);
      this.wait = setTimeout(() => void this.load(false), SETTLE_MS);
    };
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(again).observe(this.tree);
    new MutationObserver(again).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  }

  private query(more: Readonly<Record<string, string>>): string {
    return new URLSearchParams({ ...(this.ask.cut ? { cut: this.ask.cut } : {}), ...(this.ask.year !== undefined ? { year: String(this.ask.year) } : {}), ...more }).toString();
  }

  /** Reads the tree for the pane as it stands; `fresh` reads it even when the pane has not changed, because the goals may have. */
  async load(fresh = true): Promise<void> {
    const width = Math.round(this.tree.clientWidth);
    if (!this.el.isConnected || !width) return;
    const theme = document.documentElement.dataset['theme'] === 'dark' ? 'dark' : 'light';
    const key = `${width}:${theme}`;
    if (!fresh && key === this.drawn) return;
    this.drawn = key;
    const res = await fetch(`${this.api}/goals/picture?${this.query({ width: String(width), theme, ground: 'none' })}`, { credentials: 'same-origin' }).catch(() => undefined);
    // A read that a later one overtook is dropped.
    if (this.drawn !== key) return;
    if (!res?.ok) {
      const said = res ? ((await res.json().catch(() => ({}))) as { message?: string; error?: string }) : {};
      this.tree.replaceChildren(h('p', 'v-rm-guest', said.message ?? said.error ?? 'The goals could not be read; try again.'));
      return;
    }
    this.tree.innerHTML = await res.text();
  }
}
