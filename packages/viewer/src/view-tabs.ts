/**
 * The view switcher a document wears inside the hub's frame: its first
 * views as tabs in a floating island beside the view list's button, and
 * how many more the list holds. Outside the frame it stays hidden; the
 * sidebar is the switcher there.
 */
import { pickerOrder, type BundleView } from './bundle.ts';
import { h } from './dom.ts';

/** How many views the island names; the rest are a click away in the list. */
export const TABS_SHOWN = 4;

/** The views the island names, in list order: the first few, and the current one always, in place of the last when it sits further down. */
export function tabsShown<V extends { readonly id: string }>(order: readonly V[], currentId: string | undefined): V[] {
  const shown = order.slice(0, TABS_SHOWN);
  const current = order.find((v) => v.id === currentId);
  if (current && !shown.includes(current)) shown[shown.length - 1] = current;
  return shown;
}

export class ViewTabs {
  readonly el: HTMLElement;
  private order: readonly BundleView[] = [];

  constructor(
    private readonly onPick: (view: BundleView) => void,
    /** Opens the full view list. */
    private readonly onMore: () => void,
  ) {
    this.el = h('nav', 'v-viewtabs');
    this.el.setAttribute('aria-label', 'Views');
  }

  render(views: readonly BundleView[], currentId: string | undefined, parts: boolean): void {
    this.order = pickerOrder(views, parts);
    this.mark(currentId);
  }

  /** Marks the view the reader is on, which always has a tab; none while the overview shows. */
  mark(currentId: string | undefined): void {
    const { order } = this;
    const shown = tabsShown(order, currentId);
    const tabs = shown.map((v) => {
      const b = h('button', 'v-tab', v.title);
      b.type = 'button';
      b.title = v.title;
      if (v.id === currentId) b.setAttribute('aria-current', 'page');
      b.addEventListener('click', () => this.onPick(v));
      return b;
    });
    const rest = order.length - shown.length;
    if (rest > 0) {
      const more = h('button', 'v-tab v-tab-more', `${order.length} views`);
      more.type = 'button';
      more.title = `Every view of this document (V)`;
      more.addEventListener('click', () => this.onMore());
      tabs.push(more);
    }
    this.el.replaceChildren(...tabs);
    this.el.hidden = order.length < 2;
  }
}
