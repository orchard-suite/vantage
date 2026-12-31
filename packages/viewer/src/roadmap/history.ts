/**
 * The finished work a roadmap has read (VAN-3051). The first read carries
 * all the open work and the newest finished work; the rest is read a page
 * at a time as the reader goes back, and kept here through every live
 * read, so the past they opened stays while the present moves.
 */
import { isOpen, type RoadmapData, type RoadmapItem, type RoadmapPast } from '@vantage/layout/core';
import type { Narrowed, RoadmapSource } from './source.ts';

export class History {
  private readonly older = new Map<string, RoadmapItem>();
  /** In lanes by a field, the lanes only older work sits in. */
  private readonly lanes = new Map<string, RoadmapData['lanes'][number]>();
  private base: RoadmapData | undefined;
  /** Where the pages read so far stop; none when every finished item is here. */
  private past: RoadmapPast | undefined;
  /** The epics whose finished parts were read apart, for their paths. */
  private readonly filled = new Set<string>();
  /** Counts the sets of items it held: a page read for an earlier one is dropped. */
  private set = 0;

  constructor(
    private readonly source: Pick<RoadmapSource, 'past'>,
    private readonly at: () => Narrowed,
  ) {}

  /** Forgets the past, for a different set of items. */
  reset(): void {
    this.set++;
    this.filled.clear();
    this.older.clear();
    this.lanes.clear();
    this.base = undefined;
    this.past = undefined;
  }

  /** Takes a first read, or a newer copy of it, and answers it with the past beside it. */
  take(data: RoadmapData): RoadmapData {
    const had = this.base;
    this.base = data;
    const from = data.past?.from;
    const newest = had?.items.reduce((d, i) => (i.ended && i.ended > d ? i.ended : d), '');
    // Nothing older is held, or so much finished since that the pages held no longer meet this read: start from it.
    if (from === undefined || !this.older.size || (newest !== undefined && newest < from)) {
      this.older.clear();
      this.past = data.past;
      return data;
    }
    const here = new Set(data.items.map((i) => i.key));
    // What newer finished work pushed out of the first read joins the past; what left the read's own days was reopened or discarded.
    for (const i of had?.items ?? []) if (i.ended && i.ended <= from) this.older.set(i.key, i);
    for (const [k, i] of this.older) if (here.has(k) || (i.ended ?? '') > from) this.older.delete(k);
    return this.merged();
  }

  /** Reads the next page back; answers all it holds, or nothing when there is no page or its items are no longer the ones shown. */
  async more(): Promise<RoadmapData | undefined> {
    const [next, set] = [this.past?.next, this.set];
    if (!next || !this.source.past) return undefined;
    const page = await this.source.past(next, this.at());
    if (set !== this.set || this.past?.next !== next) return undefined;
    this.past = page.past;
    return this.add(page);
  }

  /** Reads an epic's own finished parts, every page of them, when the past held stops short; answers all it holds, or nothing when none were missing. */
  async fill(epic: string): Promise<RoadmapData | undefined> {
    const set = this.set;
    if (!this.past || !this.source.past || this.filled.has(epic)) return undefined;
    this.filled.add(epic);
    let out: RoadmapData | undefined;
    try {
      for (let next: string | undefined = 'newest'; next; ) {
        const page: RoadmapData = await this.source.past(next, { ...this.at(), parent: epic });
        if (set !== this.set) return undefined;
        out = this.add(page);
        next = page.past?.next;
      }
    } catch (err) {
      this.filled.delete(epic);
      throw err;
    }
    return out;
  }

  private add(page: RoadmapData): RoadmapData {
    const here = new Set(this.base?.items.map((i) => i.key));
    if (page.lanesBy) for (const l of page.lanes) this.lanes.set(l.id, l);
    for (const i of page.items) if (!isOpen(i) && !here.has(i.key)) this.older.set(i.key, i);
    return this.merged();
  }

  private merged(): RoadmapData {
    const { past: _, ...base } = this.base!;
    const apart = [...this.lanes.values()].filter((l) => !base.lanes.some((x) => x.id === l.id));
    return { ...base, ...(apart.length ? { lanes: [...base.lanes, ...apart] } : {}), items: [...base.items, ...this.older.values()], ...(this.past ? { past: this.past } : {}) };
  }
}
