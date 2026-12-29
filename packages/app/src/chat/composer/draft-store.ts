// upstream: t3code composer.drafts@26b1b48a743ceaf7d83c5de478b10f87448b4bfd
/**
 * What a person has written and not sent, kept for each conversation and
 * for the new chat. A draft survives leaving the page and coming back: it
 * is written to the browser's own storage a moment after the last key, and
 * at once when the page is hidden. Two tabs share the drafts; where both
 * wrote the same one, the later writing stands. A sent draft stays a day as
 * an empty mark, so a tab that still holds its words learns they were sent.
 * The new chat's draft also says which space its conversation will be kept
 * in, so the page, the dock, and a reload all start it in the same one.
 */
import { useSyncExternalStore } from 'react';

export const COMPOSER_DRAFT_STORAGE_KEY = 'vantage:sprout-drafts:v1';
const COMPOSER_DRAFT_STORAGE_VERSION = 1;
export const COMPOSER_PERSIST_DEBOUNCE_MS = 300;
/** The new chat's draft, among the conversations' ids. */
export const NEW_CHAT_DRAFT_KEY = '';
const CLEARED_MARK_MS = 24 * 60 * 60 * 1000;

export interface ComposerDraft {
  readonly prompt: string;
  /** The space a new chat's conversation will be kept in, by its slug; none keeps it in no space. */
  readonly space?: string;
}

/** One draft as it is kept: its words, its space, and when they were last written. An empty one says the draft was cleared then. */
interface Kept extends ComposerDraft {
  readonly at: number;
}

type KeptDrafts = Readonly<Record<string, Kept>>;

export type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

export interface DraftStoreOptions {
  readonly storage?: DraftStorage | undefined;
  readonly debounceMs?: number;
  readonly now?: () => number;
}

const EMPTY: ComposerDraft = Object.freeze({ prompt: '' });

export function composerDraftHasUserContent(draft: ComposerDraft | null | undefined): boolean {
  return draft !== null && draft !== undefined && draft.prompt.trim().length > 0;
}

/** Whether two drafts hold the same words and the same space, whenever each was written. */
const same = (a: ComposerDraft | undefined, b: ComposerDraft): boolean => (a?.prompt ?? '') === b.prompt && a?.space === b.space;

function isKept(value: unknown): value is Kept {
  if (typeof value !== 'object' || value === null) return false;
  const kept = value as { prompt?: unknown; space?: unknown; at?: unknown };
  return typeof kept.prompt === 'string' && (kept.space === undefined || typeof kept.space === 'string') && typeof kept.at === 'number' && Number.isFinite(kept.at);
}

/** What storage holds, when it is this version's and whole; anything else reads as nothing kept. */
export function readKeptDrafts(text: string | null): KeptDrafts {
  if (!text) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {};
  }
  if (typeof parsed !== 'object' || parsed === null) return {};
  const { version, drafts } = parsed as { version?: unknown; drafts?: unknown };
  if (version !== COMPOSER_DRAFT_STORAGE_VERSION || typeof drafts !== 'object' || drafts === null) return {};
  const kept: Record<string, Kept> = {};
  for (const [key, value] of Object.entries(drafts)) if (isKept(value)) kept[key] = value;
  return kept;
}

/** Both sides' drafts, each key at whichever side wrote it later. */
export function mergeKeptDrafts(mine: KeptDrafts, theirs: KeptDrafts): KeptDrafts {
  const merged: Record<string, Kept> = { ...theirs };
  for (const [key, kept] of Object.entries(mine)) {
    const other = theirs[key];
    if (!other || kept.at >= other.at) merged[key] = kept;
  }
  return merged;
}

export interface DraftStore {
  read(key: string): ComposerDraft;
  setPrompt(key: string, prompt: string): void;
  /** Keeps the draft's conversation in a space, by its slug; none in no space. Its words stay. */
  setSpace(key: string, space: string | null): void;
  /** Empties a draft: its words and its space. */
  clear(key: string): void;
  /** The conversations that hold words not sent yet. */
  keys(): readonly string[];
  subscribe(listener: () => void): () => void;
  /** Writes what waits to storage now. */
  flush(): void;
  /** Storage changed under this tab: another tab wrote. */
  sync(): void;
}

export function createDraftStore(options: DraftStoreOptions = {}): DraftStore {
  const { storage, debounceMs = COMPOSER_PERSIST_DEBOUNCE_MS, now = Date.now } = options;
  const load = (): KeptDrafts => {
    try {
      return readKeptDrafts(storage?.getItem(COMPOSER_DRAFT_STORAGE_KEY) ?? null);
    } catch {
      return {};
    }
  };
  let kept: KeptDrafts = load();
  let views = new Map<string, ComposerDraft>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();

  const changed = (): void => {
    views = new Map();
    for (const listener of listeners) listener();
  };

  const flush = (): void => {
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    if (!storage) return;
    try {
      // Another tab may have written since this one read: its newer drafts stand.
      const merged = mergeKeptDrafts(kept, load());
      // A cleared draft stays as an empty mark for a day, so a tab that still holds its words learns they were sent.
      const oldest = now() - CLEARED_MARK_MS;
      kept = Object.fromEntries(Object.entries(merged).filter(([, draft]) => draft.prompt.length > 0 || draft.at >= oldest));
      if (Object.keys(kept).length === 0) storage.removeItem(COMPOSER_DRAFT_STORAGE_KEY);
      else storage.setItem(COMPOSER_DRAFT_STORAGE_KEY, JSON.stringify({ version: COMPOSER_DRAFT_STORAGE_VERSION, drafts: kept }));
    } catch {
      // Storage is full or shut: the draft lives as long as the page does.
    }
  };

  const write = (key: string, prompt: string, space: string | undefined): void => {
    if (same(kept[key], { prompt, ...(space ? { space } : {}) })) return;
    kept = { ...kept, [key]: { prompt, ...(space ? { space } : {}), at: now() } };
    changed();
    if (timer !== undefined) clearTimeout(timer);
    timer = setTimeout(flush, debounceMs);
  };

  return {
    read(key) {
      let view = views.get(key);
      if (!view) {
        const { prompt = '', space } = kept[key] ?? {};
        view = prompt || space ? { prompt, ...(space ? { space } : {}) } : EMPTY;
        views.set(key, view);
      }
      return view;
    },
    setPrompt: (key, prompt) => write(key, prompt, kept[key]?.space),
    setSpace: (key, space) => write(key, kept[key]?.prompt ?? '', space ?? undefined),
    clear: (key) => write(key, '', undefined),
    keys: () => Object.keys(kept).filter((key) => composerDraftHasUserContent(kept[key])),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    flush,
    sync() {
      const next = mergeKeptDrafts(kept, load());
      const unmoved = Object.entries(next).every(([key, draft]) => same(kept[key], draft));
      kept = next;
      if (!unmoved) changed();
    },
  };
}

function browserStorage(): DraftStorage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

/** The drafts of this browser. */
export const composerDrafts: DraftStore = createDraftStore({ storage: browserStorage() });

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  window.addEventListener('pagehide', () => composerDrafts.flush());
  window.addEventListener('storage', (event) => {
    if (event.key === COMPOSER_DRAFT_STORAGE_KEY || event.key === null) composerDrafts.sync();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') composerDrafts.flush();
  });
}

/** One conversation's draft, drawn again when it changes. */
export function useComposerDraft(key: string, from: DraftStore = composerDrafts): ComposerDraft {
  return useSyncExternalStore(
    from.subscribe,
    () => from.read(key),
    () => EMPTY,
  );
}
