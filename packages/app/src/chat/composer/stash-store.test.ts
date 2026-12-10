// upstream: t3code apps/web/src/promptStashStore.test.ts@bb3d32f7cd7f8e1251c07dc931a5baec6de9bd9c
import { describe, expect, spyOn, test } from 'bun:test';
import type { DraftStorage } from './draft-store.ts';
import { MAX_STASH_ENTRIES, PROMPT_STASH_STORAGE_KEY, createPromptStashStore, type PromptStashEntry } from './stash-store.ts';

function memoryStorage(): DraftStorage & { readonly items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

const entry = (id: string): PromptStashEntry => ({ id, createdAt: '2026-07-24T12:00:00.000Z', prompt: `prompt ${id}` });
const ids = (entries: ReadonlyArray<PromptStashEntry>) => entries.map((e) => e.id);

describe('the prompt stash', () => {
  test('distinguishes a memory-only write (written, not durable) from a failed one', () => {
    const memoryOnly = createPromptStashStore(undefined);
    expect(memoryOnly.stashEntry(entry('memory-only'))).toEqual({ full: false, written: true, durable: false });
    expect(ids(memoryOnly.entries())).toEqual(['memory-only']);

    const quota = memoryStorage();
    quota.setItem = () => {
      throw new Error('QuotaExceededError');
    };
    const error = spyOn(console, 'error').mockImplementation(() => undefined);
    const failing = createPromptStashStore(quota);
    expect(failing.stashEntry(entry('rejected'))).toEqual({ full: false, written: false, durable: false });
    expect(failing.entries()).toEqual([]);
    error.mockRestore();
  });

  test('a durable write lands newest first and survives a reload', () => {
    const storage = memoryStorage();
    const store = createPromptStashStore(storage);
    store.stashEntry(entry('first'));
    expect(store.stashEntry(entry('second'))).toEqual({ full: false, written: true, durable: true });
    expect(ids(createPromptStashStore(storage).entries())).toEqual(['second', 'first']);
  });

  test('never discards a stashed prompt to make room', () => {
    const store = createPromptStashStore(memoryStorage());
    for (let i = 0; i < MAX_STASH_ENTRIES; i++) store.stashEntry(entry(String(i)));
    expect(store.stashEntry(entry('one-too-many'))).toEqual({ full: true, written: false, durable: false });
    expect(store.entries()).toHaveLength(MAX_STASH_ENTRIES);
  });

  // regression: stashing in one tab erased what another tab stashed after it loaded
  test('keeps an entry another tab stashed after this tab loaded', () => {
    const shared = memoryStorage();
    const thisTab = createPromptStashStore(shared);
    createPromptStashStore(shared).stashEntry(entry('other-tab'));
    thisTab.stashEntry(entry('this-tab'));
    expect(ids(readSaved(shared))).toEqual(['this-tab', 'other-tab']);
    // The other tab's take stands too.
    const otherTab = createPromptStashStore(shared);
    expect(otherTab.takeEntry('other-tab').entry?.id).toBe('other-tab');
    thisTab.sync();
    expect(ids(thisTab.entries())).toEqual(['this-tab']);
  });

  test('takes an entry out once, and a missing one is nothing to take', () => {
    const store = createPromptStashStore(memoryStorage());
    store.stashEntry(entry('kept'));
    expect(store.takeEntry('kept')).toEqual({ entry: entry('kept'), durable: true });
    expect(store.takeEntry('kept')).toEqual({ entry: null, durable: true });
    expect(store.entries()).toEqual([]);
  });

  test('drops entries another tab cleared from storage, but keeps them when storage cannot be read', () => {
    const storage = memoryStorage();
    const store = createPromptStashStore(storage);
    store.stashEntry(entry('kept'));
    const read = storage.getItem;
    storage.getItem = () => {
      throw new Error('SecurityError');
    };
    store.sync();
    expect(ids(store.entries())).toEqual(['kept']);
    storage.getItem = read;
    storage.removeItem(PROMPT_STASH_STORAGE_KEY);
    store.sync();
    expect(store.entries()).toEqual([]);
    store.stashEntry(entry('new'));
    expect(ids(readSaved(storage))).toEqual(['new']);
  });

  test('reads past a stored entry it cannot use', () => {
    const storage = memoryStorage();
    storage.setItem(PROMPT_STASH_STORAGE_KEY, JSON.stringify({ version: 1, entries: [entry('good'), { id: 4 }] }));
    expect(ids(createPromptStashStore(storage).entries())).toEqual(['good']);
  });
});

function readSaved(storage: DraftStorage): PromptStashEntry[] {
  const parsed: { entries: PromptStashEntry[] } = JSON.parse(storage.getItem(PROMPT_STASH_STORAGE_KEY) ?? '{}');
  return parsed.entries;
}
