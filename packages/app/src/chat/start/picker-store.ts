/**
 * What the space picker asks, for the whole tab: where a new conversation
 * goes, or where one that is there moves to. A door asks; the one picker the
 * frame draws shows it, and hands back what the person chose.
 */
import { useSyncExternalStore } from 'react';

export interface SpaceAsk {
  /** What the pick is for, over the list. */
  readonly title: string;
  /** Where the person or the conversation is now, first in the list and named as such: a space's slug, or null for no space. */
  readonly current?: string | null | undefined;
  /** Given the space picked, by its slug, or null for no space. */
  readonly pick: (space: string | null) => void;
}

export class SpacePickerStore {
  private asked: SpaceAsk | null = null;
  private readonly heard = new Set<() => void>();
  get = (): SpaceAsk | null => this.asked;
  subscribe = (fn: () => void): (() => void) => {
    this.heard.add(fn);
    return () => this.heard.delete(fn);
  };
  private set(next: SpaceAsk | null): void {
    if (next === this.asked) return;
    this.asked = next;
    for (const fn of this.heard) fn();
  }
  ask(what: SpaceAsk): void {
    this.set(what);
  }
  close(): void {
    this.set(null);
  }
  pick(space: string | null): void {
    const { asked } = this;
    this.close();
    asked?.pick(space);
  }
}

export const spacePicker = new SpacePickerStore();

export const useSpaceAsk = (from: SpacePickerStore = spacePicker): SpaceAsk | null => useSyncExternalStore(from.subscribe, from.get, from.get);
