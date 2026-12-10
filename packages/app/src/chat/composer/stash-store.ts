// upstream: t3code composer.stash@5860bfcc94085d5f1496f85ad251960f8606aa6e
// upstream: t3code apps/web/src/promptStashStore.ts@bb3d32f7cd7f8e1251c07dc931a5baec6de9bd9c
/**
 * Drafts set aside for later, newest first, kept in this browser. A write
 * lands in storage before the box is cleared, so a closed tab never loses
 * one, and every write starts from what storage holds, so another tab's
 * stash survives it. Sprout's prompt holds text and mentions only; T3's
 * images, files, and context records have no form here yet.
 */
import { useSyncExternalStore } from 'react';
import type { DraftStorage } from './draft-store.ts';

export const PROMPT_STASH_STORAGE_KEY = 'vantage:sprout-prompt-stash:v1';
const PROMPT_STASH_STORAGE_VERSION = 1;

// A sanity bound; storage quota is the real limit and reports its own failure.
export const MAX_STASH_ENTRIES = 100;

export interface PromptStashEntry {
  readonly id: string;
  readonly createdAt: string;
  readonly prompt: string;
}

export interface PromptStashStore {
  entries(): ReadonlyArray<PromptStashEntry>;
  /** `full`: the stash already holds MAX_STASH_ENTRIES. `written`: false when the write failed and nothing was kept. `durable`: false when the entry will not survive a reload. */
  stashEntry(entry: PromptStashEntry): { readonly full: boolean; readonly written: boolean; readonly durable: boolean };
  /** `durable`: false when the removal was not saved, so a reload brings the entry back. */
  takeEntry(entryId: string): { readonly entry: PromptStashEntry | null; readonly durable: boolean };
  /** Read storage again, after another tab wrote it. */
  sync(): void;
  subscribe(listener: () => void): () => void;
}

function isEntry(value: unknown): value is PromptStashEntry {
  if (typeof value !== 'object' || value === null) return false;
  const entry: Partial<Record<keyof PromptStashEntry, unknown>> = value;
  return typeof entry.id === 'string' && typeof entry.createdAt === 'string' && typeof entry.prompt === 'string';
}

export function readStashEntries(raw: string | null): ReadonlyArray<PromptStashEntry> | null {
  if (typeof raw !== 'string' || raw.length === 0) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || !('entries' in parsed) || !Array.isArray(parsed.entries)) return null;
    return parsed.entries.filter(isEntry);
  } catch {
    return null;
  }
}

/** `storage` absent keeps the stash in memory for this page only. */
export function createPromptStashStore(storage: DraftStorage | undefined): PromptStashStore {
  const listeners = new Set<() => void>();
  const readStored = (): ReadonlyArray<PromptStashEntry> | null => {
    try {
      const raw = storage?.getItem(PROMPT_STASH_STORAGE_KEY);
      // Nothing stored means the stash was cleared, as when site data is cleared; storage that throws keeps what this page holds.
      if (raw === null) return [];
      return readStashEntries(raw ?? null);
    } catch {
      return null;
    }
  };
  let entries: ReadonlyArray<PromptStashEntry> = readStored() ?? [];
  const set = (next: ReadonlyArray<PromptStashEntry>): void => {
    entries = next;
    for (const listener of listeners) listener();
  };
  // Clear the box only after a durable write.
  const persist = (next: ReadonlyArray<PromptStashEntry>): { written: boolean; durable: boolean } => {
    if (!storage) return { written: true, durable: false };
    try {
      storage.setItem(PROMPT_STASH_STORAGE_KEY, JSON.stringify({ version: PROMPT_STASH_STORAGE_VERSION, entries: next }));
      return { written: true, durable: true };
    } catch (error) {
      console.error('[PROMPT-STASH] Could not persist stash (storage quota?).', error);
      return { written: false, durable: false };
    }
  };
  // Starts each write from storage, so other tabs' stashes and takes survive.
  const latest = (): ReadonlyArray<PromptStashEntry> => readStored() ?? entries;

  return {
    entries: () => entries,
    stashEntry(entry) {
      const current = latest();
      // Never discard a stashed prompt to make room; the person decides what to remove.
      if (current.length >= MAX_STASH_ENTRIES) return { full: true, written: false, durable: false };
      const next = [entry, ...current];
      const { written, durable } = persist(next);
      // A failed write must not duplicate the box, which stays as it was.
      if (!written) return { full: false, written: false, durable: false };
      set(next);
      return { full: false, written: true, durable };
    },
    takeEntry(entryId) {
      const current = latest();
      const entry = current.find((candidate) => candidate.id === entryId) ?? null;
      if (!entry) return { entry: null, durable: true };
      const next = current.filter((candidate) => candidate.id !== entryId);
      const { durable } = persist(next);
      set(next);
      return { entry, durable };
    },
    sync() {
      if (storage) set(readStored() ?? entries);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function browserStorage(): DraftStorage | undefined {
  // Reaching localStorage itself can throw a SecurityError.
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

/** This browser's stash. */
export const promptStash: PromptStashStore = createPromptStashStore(browserStorage());

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  // Storage events fire only for other tabs' writes; a null key means storage was cleared.
  window.addEventListener('storage', (event) => {
    if (event.key === PROMPT_STASH_STORAGE_KEY || event.key === null) promptStash.sync();
  });
}

const NONE: ReadonlyArray<PromptStashEntry> = [];

/** The stash's entries, drawn again when they change. */
export function usePromptStash(from: PromptStashStore = promptStash): ReadonlyArray<PromptStashEntry> {
  return useSyncExternalStore(from.subscribe, from.entries, () => NONE);
}
