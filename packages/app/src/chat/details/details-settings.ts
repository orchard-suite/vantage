/**
 * The details card's settings and whether it shows, kept on this device as
 * T3 Code keeps its client settings: which items show, the blocks' order,
 * and, for each conversation, whether the card is open beside the chat
 * (open until closed) or open as a popover (closed until asked for).
 */
import { useSyncExternalStore } from 'react';
import { DEFAULT_THREAD_DETAILS_SETTINGS, type ThreadDetailsSettings } from './details-items.ts';

export const THREAD_DETAILS_SETTINGS_KEY = 'sprout.thread-details';
export const THREAD_DETAILS_VISIBILITY_KEY = 'sprout.thread-details-open';

export type ThreadDetailsPresentation = 'inline' | 'popover';

const listeners = new Set<() => void>();
const notify = (): void => {
  for (const listener of listeners) listener();
};

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // A browser that keeps no storage keeps the choice for this visit only.
    memory.set(key, JSON.stringify(value));
  }
  notify();
}

const memory = new Map<string, string>();
const raw = (key: string): string | null => read(key) ?? memory.get(key) ?? null;

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

function parseSettings(text: string | null): ThreadDetailsSettings {
  if (text === null) return DEFAULT_THREAD_DETAILS_SETTINGS;
  try {
    const v: unknown = JSON.parse(text);
    if (typeof v !== 'object' || v === null) return DEFAULT_THREAD_DETAILS_SETTINGS;
    const items = 'items' in v && typeof v.items === 'object' && v.items !== null ? Object.fromEntries(Object.entries(v.items).filter(([, b]) => typeof b === 'boolean')) : {};
    return { items, order: 'order' in v ? strings(v.order) : [] };
  } catch {
    return DEFAULT_THREAD_DETAILS_SETTINGS;
  }
}

let heldSettings: { readonly raw: string | null; readonly value: ThreadDetailsSettings } | null = null;

export function getThreadDetailsSettings(): ThreadDetailsSettings {
  const now = raw(THREAD_DETAILS_SETTINGS_KEY);
  if (heldSettings?.raw !== now) heldSettings = { raw: now, value: parseSettings(now) };
  return heldSettings.value;
}

export function updateThreadDetailsSettings(change: Partial<ThreadDetailsSettings>): void {
  write(THREAD_DETAILS_SETTINGS_KEY, { ...getThreadDetailsSettings(), ...change });
}

export function useThreadDetailsSettings<T>(select: (settings: ThreadDetailsSettings) => T): T {
  const settings = useSyncExternalStore(subscribe, getThreadDetailsSettings, getThreadDetailsSettings);
  return select(settings);
}

interface Visibility {
  readonly inlineOpen: boolean;
  readonly popoverOpen: boolean;
}

const DEFAULT_VISIBILITY: Visibility = { inlineOpen: true, popoverOpen: false };

let heldOpen: { readonly raw: string | null; readonly value: Readonly<Record<string, Visibility>> } | null = null;

function openByConversation(): Readonly<Record<string, Visibility>> {
  const now = raw(THREAD_DETAILS_VISIBILITY_KEY);
  if (heldOpen?.raw === now) return heldOpen.value;
  let value: Record<string, Visibility> = {};
  try {
    const v: unknown = now === null ? {} : JSON.parse(now);
    // Only the inline choice is kept: a popover never reopens by itself.
    if (typeof v === 'object' && v !== null) value = Object.fromEntries(Object.entries(v).filter(([, b]) => typeof b === 'boolean').map(([id, b]) => [id, { inlineOpen: b as boolean, popoverOpen: false }]));
  } catch {
    value = {};
  }
  heldOpen = { raw: now, value };
  return value;
}

/** The popover's state lives for the visit; the inline choice is kept. */
const popovers = new Map<string, boolean>();

export function threadDetailsOpen(conversationId: string | null, presentation: ThreadDetailsPresentation): boolean {
  if (conversationId === null) return false;
  if (presentation === 'popover') return popovers.get(conversationId) ?? false;
  return (openByConversation()[conversationId] ?? DEFAULT_VISIBILITY).inlineOpen;
}

export function setThreadDetailsOpen(conversationId: string, presentation: ThreadDetailsPresentation, open: boolean): void {
  if (threadDetailsOpen(conversationId, presentation) === open) return;
  if (presentation === 'popover') {
    popovers.set(conversationId, open);
    notify();
    return;
  }
  const kept = Object.fromEntries(Object.entries(openByConversation()).map(([id, v]) => [id, v.inlineOpen]));
  // Open is the default, so only a closed card is kept.
  const { [conversationId]: _was, ...rest } = kept;
  write(THREAD_DETAILS_VISIBILITY_KEY, open ? rest : { ...rest, [conversationId]: false });
}

export function toggleThreadDetails(conversationId: string, presentation: ThreadDetailsPresentation): void {
  setThreadDetailsOpen(conversationId, presentation, !threadDetailsOpen(conversationId, presentation));
}

export function useThreadDetailsOpen(conversationId: string | null, presentation: ThreadDetailsPresentation): boolean {
  return useSyncExternalStore(
    subscribe,
    () => threadDetailsOpen(conversationId, presentation),
    () => threadDetailsOpen(conversationId, presentation),
  );
}

/** Calls back when the settings change here or in another tab. */
function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent): void => {
    if (event.key === THREAD_DETAILS_SETTINGS_KEY || event.key === THREAD_DETAILS_VISIBILITY_KEY) listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

/** Forgets the visit's popovers and what was read, as a reload does. */
export function resetThreadDetailsForTests(): void {
  popovers.clear();
  memory.clear();
  heldSettings = null;
  heldOpen = null;
}
