/**
 * The guide's panel, in the place Sprout's dock takes beside the page: only
 * one of the two is open. It shows the guide's page for the page the
 * reader is on, so it says nothing of its own but whether it is open.
 */
import { useSyncExternalStore } from 'react';
import { dock, type DockStore } from './dock-store.ts';

export class GuideStore {
  private on = false;
  private readonly heard = new Set<() => void>();
  constructor(private readonly beside: DockStore = dock) {
    beside.subscribe(() => {
      if (beside.get().open) this.close();
    });
  }
  get = (): boolean => this.on;
  subscribe = (fn: () => void): (() => void) => {
    this.heard.add(fn);
    return () => this.heard.delete(fn);
  };
  private set(on: boolean): void {
    if (on === this.on) return;
    this.on = on;
    for (const fn of this.heard) fn();
  }
  open(): void {
    this.beside.close();
    this.set(true);
  }
  close(): void {
    this.set(false);
  }
  toggle(): void {
    if (this.on) this.close();
    else this.open();
  }
}

export const guide = new GuideStore();

export const useGuideOpen = (from: GuideStore = guide): boolean => useSyncExternalStore(from.subscribe, from.get, from.get);
