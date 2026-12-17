/**
 * Sprout's dock (VAN-5042 points 1 and 2): whether it is open and which
 * conversation it shows. The frame keeps one, so the dock stays as it was
 * while the person moves between pages, and the tab remembers it across a
 * reload. A conversation of none is the person's conversation for today
 * (VAN-5042 point 5); `NEW_CHAT` is a new one-off.
 */
import { useSyncExternalStore } from 'react';
import type { ConversationSummary } from '../../../hub/src/sprout/contract.ts';
import type { HandIn } from '../chat/hand-in/hand-in.ts';

/** The dock's new one-off conversation, apart from today's. */
export const NEW_CHAT = 'new';

/**
 * The conversation that stands for today: the one the person's first
 * message of the day made, or, until then, yesterday's while its turn is
 * still at work or waits on them, so a new day never cuts a turn in half.
 * None is the new chat whose first message makes today's.
 */
export function todayOf(list: readonly ConversationSummary[], day: string): ConversationSummary | undefined {
  const days = list.filter((c) => c.day !== undefined && !c.side);
  return days.find((c) => c.day === day) ?? days.filter((c) => c.day! < day && (c.state === 'working' || c.state === 'waiting')).sort((a, b) => b.day!.localeCompare(a.day!))[0];
}

export interface DockState {
  readonly open: boolean;
  /** The conversation the dock shows: null is today's, `NEW_CHAT` a new one-off. */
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
  /** Words handed to Sprout from the page, waiting for the dock to put them in its draft. */
  private handed: string[] = [];
  /** What a door outside the hub handed in, waiting for the person's yes or no (VAN-5076). */
  private offered: HandIn | null = null;
  private offers = 0;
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
  /**
   * Hands words to Sprout from the page (VAN-5042 point 7): a mention, a
   * sentence, a notice. They go into the draft of the conversation the dock
   * shows, and the dock opens on it; nothing makes a conversation of its own.
   */
  handOver(words: string): void {
    if (!words.trim()) return;
    this.handed = [...this.handed, words.trim()];
    if (this.state.open) for (const fn of this.heard) fn();
    else this.open();
  }
  /**
   * Opens the dock on the conversation a door outside the hub names, which
   * asks the person whether to send what the door handed in. Nothing goes
   * until they say yes; a second hand-in replaces one not yet answered.
   */
  offer(handIn: Omit<HandIn, 'id'>): void {
    this.offered = { ...handIn, id: String(++this.offers) };
    this.set({ open: true, conversation: handIn.to === 'today' ? null : NEW_CHAT });
    for (const fn of this.heard) fn();
  }
  offeredNow = (): HandIn | null => this.offered;
  /** The person answered the hand-in: it is asked no more. */
  answered(id: string): void {
    if (this.offered?.id !== id) return;
    this.offered = null;
    for (const fn of this.heard) fn();
  }
  /** The words handed over since the dock last took them. */
  takeHanded(): readonly string[] {
    const out = this.handed;
    this.handed = [];
    return out;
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

/** What a door outside the hub handed in, until the person answers it. */
export function useHandIn(from: DockStore = dock): HandIn | null {
  return useSyncExternalStore(from.subscribe, from.offeredNow, from.offeredNow);
}
