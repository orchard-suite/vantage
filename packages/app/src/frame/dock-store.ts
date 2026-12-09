/**
 * Sprout's dock (VAN-5042 points 1 and 2): whether it is open and which
 * conversation it shows. The frame keeps one, so the dock stays as it was
 * while the person moves between pages, and the tab remembers it across a
 * reload. A conversation of none is the new chat.
 */
import { useSyncExternalStore } from 'react';

export interface DockState {
  readonly open: boolean;
  /** The conversation the dock shows; null is the new chat. */
  readonly conversation: string | null;
  /** The page the dock went full screen from, where it comes back to. */
  readonly back?: string;
}

const KEY = 'sprout.dock';
const CLOSED: DockState = { open: false, conversation: null };

function read(storage: Storage | undefined): DockState {
  try {
    const raw = storage?.getItem(KEY);
    if (!raw) return CLOSED;
    const o: unknown = JSON.parse(raw);
    if (typeof o !== 'object' || o === null) return CLOSED;
    const r = o as Record<string, unknown>;
    return { open: r['open'] === true, conversation: typeof r['conversation'] === 'string' ? r['conversation'] : null, ...(typeof r['back'] === 'string' ? { back: r['back'] } : {}) };
  } catch {
    return CLOSED;
  }
}

export class DockStore {
  private state: DockState;
  private readonly heard = new Set<() => void>();
  constructor(private readonly storage: Storage | undefined = typeof sessionStorage === 'undefined' ? undefined : sessionStorage) {
    this.state = read(storage);
  }
  get = (): DockState => this.state;
  subscribe = (fn: () => void): (() => void) => {
    this.heard.add(fn);
    return () => this.heard.delete(fn);
  };
  private set(next: DockState): void {
    if (next.open === this.state.open && next.conversation === this.state.conversation && next.back === this.state.back) return;
    this.state = next;
    try {
      this.storage?.setItem(KEY, JSON.stringify(next));
    } catch {
      // A tab that keeps nothing still has the dock while it lives.
    }
    for (const fn of this.heard) fn();
  }
  /** Opens the dock on a conversation, or on the one it showed last. */
  open(conversation?: string | null): void {
    this.set({ open: true, conversation: conversation === undefined ? this.state.conversation : conversation });
  }
  close(): void {
    this.set({ ...this.state, open: false });
  }
  toggle(): void {
    if (this.state.open) this.close();
    else this.open();
  }
  /** The dock steps aside for the full-screen view, and remembers the page it left. */
  full(conversation: string | null, back: string): void {
    this.set({ open: false, conversation, back });
  }
  /** The dock shows another conversation, open or not. */
  show(conversation: string | null): void {
    this.set({ ...this.state, conversation });
  }
}

export const dock = new DockStore();

export function useDock(from: DockStore = dock): DockState {
  return useSyncExternalStore(from.subscribe, from.get, from.get);
}
