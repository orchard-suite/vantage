// upstream: t3code sidebar.undo@c2da1308b99c5ab66675a1eb1a61d2c2f2bb211c
/**
 * The undo notice under the list: after a person settles, snoozes, or
 * unpins conversations, or discards a draft, one short line says so and
 * offers to undo it for five seconds. Several of the same act in a row undo
 * together. A new notice owns mod+z even in a text box, until the person
 * presses another key; then mod+z is the box's own undo again. An act on a
 * conversation that a later act changed again is no longer undone.
 */
import { useSyncExternalStore } from 'react';

export type UndoAction = 'Settled' | 'Snoozed' | 'Unpinned' | 'Discarded';

export const UNDO_NOTICE_MS = 5_000;

export interface UndoNotice {
  readonly action: UndoAction;
  /** How many conversations, or drafts. */
  readonly count: number;
  /** All of them were done and settled in one press. */
  readonly sweep: boolean;
}

interface Entry {
  readonly action: UndoAction;
  /** The conversations, or drafts, the act changed. */
  readonly ids: readonly string[];
  readonly undo: () => Promise<void>;
  readonly sweep: boolean;
}

const noun = (action: UndoAction, count: number): string => (action === 'Discarded' ? (count === 1 ? '1 draft' : `${count} drafts`) : count === 1 ? '1 chat' : `${count} chats`);

/** What the notice says: "Settled 1 chat", or "Settled 3 done chats" for a space swept in one press. */
export const undoSummary = (notice: UndoNotice): string => (notice.sweep ? `Settled ${notice.count} done chats` : `${notice.action} ${noun(notice.action, notice.count)}`);

/** What a reader hears once the act is undone. */
export function undoneSummary(action: UndoAction, count: number): string {
  const verb = { Settled: 'settle', Snoozed: 'snooze', Unpinned: 'unpin', Discarded: 'discard' }[action];
  return `Undid ${verb} of ${noun(action, count)}`;
}

export class UndoStore {
  private live: Entry[] = [];
  private notice: UndoNotice | null = null;
  private expiry: ReturnType<typeof setTimeout> | undefined;
  private claimed = false;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly onFailure: (error: unknown) => void = () => undefined) {}

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  readonly getNotice = (): UndoNotice | null => this.notice;

  private refresh(): void {
    const latest = this.live.at(-1);
    let count = 0;
    let sweep = true;
    for (let i = this.live.length - 1; i >= 0 && latest && this.live[i]!.action === latest.action; i--) {
      count += this.live[i]!.ids.length;
      sweep &&= this.live[i]!.sweep;
    }
    const next = latest ? { action: latest.action, count, sweep } : null;
    if (next?.action === this.notice?.action && next?.count === this.notice?.count && next?.sweep === this.notice?.sweep) return;
    this.notice = next;
    for (const l of this.listeners) l();
  }

  /** Offers to undo an act for a few seconds. An act on the same conversations before it drops it. */
  show(action: UndoAction, ids: readonly string[], undo: () => Promise<void>, sweep = false): void {
    const touched = new Set(ids);
    this.live = this.live.filter((e) => !e.ids.some((id) => touched.has(id)));
    this.live.push({ action, ids, undo, sweep });
    this.claimed = true;
    this.refresh();
    clearTimeout(this.expiry);
    this.expiry = setTimeout(() => this.expire(), UNDO_NOTICE_MS);
  }

  /** An act changed these conversations again, so an undo of an earlier one would undo the wrong thing. */
  forget(ids: readonly string[]): void {
    const touched = new Set(ids);
    this.live = this.live.filter((e) => !e.ids.some((id) => touched.has(id)));
    this.refresh();
  }

  expire(): void {
    clearTimeout(this.expiry);
    this.live = [];
    this.refresh();
  }

  /** Undoes the notice's acts: the latest run of the same act. Answers how many were undone, or none when nothing waits. */
  async undoLatest(): Promise<number | null> {
    const latest = this.live.at(-1);
    if (!latest) return null;
    const group: Entry[] = [];
    for (let i = this.live.length - 1; i >= 0 && this.live[i]!.action === latest.action; i--) group.push(this.live[i]!);
    this.live = this.live.filter((e) => !group.includes(e));
    this.refresh();
    let undone = 0;
    await Promise.all(
      group.map(async (e) => {
        try {
          await e.undo();
          undone += 1;
        } catch (error) {
          this.onFailure(error);
        }
      }),
    );
    return undone;
  }

  /** Whether mod+z undoes the notice even while a text box has the keys. */
  claimsShortcut(): boolean {
    return this.claimed && this.notice !== null;
  }

  /** Any other key, or an edit, hands mod+z back to text boxes. */
  releaseShortcut(): void {
    this.claimed = false;
  }
}

export function useUndoNotice(store: UndoStore): UndoNotice | null {
  return useSyncExternalStore(store.subscribe, store.getNotice, store.getNotice);
}
