/**
 * An epic's done shelf (VAN-3051): everything finished under it, at any
 * depth, read a page at a time from the newest when the reader opens it,
 * and kept while the page stays.
 */
import type { RoadmapData, RoadmapItem } from '@vantage/layout/core';

export interface ShelfPage {
  /** What it holds so far, newest finished first. */
  readonly items: readonly RoadmapItem[];
  /** There is more before it. */
  readonly more: boolean;
  readonly busy: boolean;
}

export class Shelves {
  private readonly held = new Map<string, ShelfPage & { readonly next?: string }>();

  constructor(
    private readonly read: (epic: string, past: string) => Promise<RoadmapData>,
    private readonly changed: () => void,
    private readonly say: (text: string) => void,
  ) {}

  of(epic: string): ShelfPage | undefined {
    return this.held.get(epic);
  }

  /** Opens an epic's shelf, or reads its next page. */
  async open(epic: string): Promise<void> {
    const had = this.held.get(epic) ?? { items: [], more: true, busy: false };
    if (had.busy || !had.more) return;
    this.held.set(epic, { ...had, busy: true });
    this.changed();
    try {
      const page = await this.read(epic, had.next ?? 'newest');
      const items = new Map([...had.items, ...page.items].map((i) => [i.key, i]));
      const newest = [...items.values()].sort((a, b) => (b.ended ?? '').localeCompare(a.ended ?? '') || a.key.localeCompare(b.key));
      this.held.set(epic, { items: newest, more: page.past !== undefined, busy: false, ...(page.past ? { next: page.past.next } : {}) });
    } catch (err) {
      if (had.items.length) this.held.set(epic, had);
      else this.held.delete(epic);
      this.say(err instanceof Error ? err.message : 'What shipped earlier could not be read.');
    }
    this.changed();
  }
}
