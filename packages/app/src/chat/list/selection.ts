// upstream: t3code apps/web/src/threadSelectionStore.ts@7b91631361d87254c4af8f543d36694baa103621
/**
 * The conversations a person selected in the list, to settle, snooze, pin,
 * or delete together. Cmd-click adds or drops one, Shift-click takes the run
 * from the anchor. The open conversation looks selected, so a new selection
 * starts from it.
 */
import { useSyncExternalStore } from 'react';

export interface SelectionState {
  readonly selected: ReadonlySet<string>;
  readonly anchor: string | null;
}

const EMPTY_SET: ReadonlySet<string> = new Set<string>();

/** The selected that must go once conversations are deleted or no longer listed. */
export function keysToDeselectAfterDelete(selected: readonly string[], deleted: ReadonlySet<string>, has: (id: string) => boolean): string[] {
  return selected.filter((key) => deleted.has(key) || !has(key));
}

export class SelectionStore {
  private state: SelectionState = { selected: EMPTY_SET, anchor: null };
  private readonly listeners = new Set<() => void>();

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getState = (): SelectionState => this.state;

  private set(next: SelectionState): void {
    if (next === this.state) return;
    this.state = next;
    for (const l of this.listeners) l();
  }

  /** The open conversation looks selected, so a new selection starts from it. */
  toggle(id: string, open: string | null = null): void {
    const next = new Set(this.state.selected);
    if (next.size === 0 && open !== null && open !== id) {
      next.add(open);
      next.add(id);
    } else if (next.has(id)) next.delete(id);
    else next.add(id);
    // A conversation Cmd-click deselected is no longer where a Shift-click range starts.
    const kept = this.state.anchor === id ? null : this.state.anchor;
    this.set({ selected: next, anchor: next.has(id) ? id : kept });
  }

  /** Every conversation from the anchor to this one, in the list's order, kept beside what was selected already. */
  rangeSelectTo(id: string, ordered: readonly string[], open: string | null = null): void {
    const anchor = this.state.selected.size === 0 ? open : this.state.anchor;
    const next = new Set(this.state.selected);
    const anchorIndex = anchor === null ? -1 : ordered.indexOf(anchor);
    const targetIndex = ordered.indexOf(id);
    if (anchorIndex === -1 || targetIndex === -1) {
      next.add(id);
      this.set({ selected: next, anchor: id });
      return;
    }
    for (let i = Math.min(anchorIndex, targetIndex); i <= Math.max(anchorIndex, targetIndex); i++) next.add(ordered[i]!);
    this.set({ selected: next, anchor });
  }

  clear(): void {
    if (this.state.selected.size === 0 && this.state.anchor === null) return;
    this.set({ selected: EMPTY_SET, anchor: null });
  }

  remove(ids: readonly string[]): void {
    const gone = new Set(ids);
    if (![...this.state.selected].some((k) => gone.has(k))) return;
    const next = new Set([...this.state.selected].filter((k) => !gone.has(k)));
    this.set({ selected: next, anchor: this.state.anchor !== null && gone.has(this.state.anchor) ? null : this.state.anchor });
  }

  hasSelection(): boolean {
    return this.state.selected.size > 0;
  }
}

/** The tab's one selection. */
export const selection = new SelectionStore();

export function useSelection(store: SelectionStore = selection): SelectionState {
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}
