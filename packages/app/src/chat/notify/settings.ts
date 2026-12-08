/**
 * The person's notification settings, kept on this device as T3 Code keeps
 * its client settings: how Sprout tells them (off, notifications, sound, or
 * both) and whether a notice shows in the page while it has focus. Both are
 * off until the person turns them on.
 */
import { useSyncExternalStore } from 'react';
import type { NotificationMode } from './sound.ts';

export interface NotificationSettings {
  readonly mode: NotificationMode;
  readonly inApp: boolean;
}

export const NOTIFICATION_SETTINGS_KEY = 'sprout.notifications';
export const DEFAULT_NOTIFICATION_SETTINGS: NotificationSettings = { mode: 'off', inApp: false };

const MODES: ReadonlySet<string> = new Set(['off', 'notifications', 'sound', 'notifications-and-sound']);
const listeners = new Set<() => void>();
let held: { readonly raw: string | null; readonly settings: NotificationSettings } | null = null;

function readRaw(): string | null {
  try {
    return localStorage.getItem(NOTIFICATION_SETTINGS_KEY);
  } catch {
    return null;
  }
}

function parse(raw: string | null): NotificationSettings {
  if (raw === null) return DEFAULT_NOTIFICATION_SETTINGS;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null) return DEFAULT_NOTIFICATION_SETTINGS;
    const mode = 'mode' in value && typeof value.mode === 'string' && MODES.has(value.mode) ? (value.mode as NotificationMode) : 'off';
    const inApp = 'inApp' in value && value.inApp === true;
    return { mode, inApp };
  } catch {
    return DEFAULT_NOTIFICATION_SETTINGS;
  }
}

export function getNotificationSettings(): NotificationSettings {
  const raw = readRaw();
  if (held?.raw !== raw) held = { raw, settings: parse(raw) };
  return held.settings;
}

export function updateNotificationSettings(change: Partial<NotificationSettings>): void {
  const next = { ...getNotificationSettings(), ...change };
  try {
    localStorage.setItem(NOTIFICATION_SETTINGS_KEY, JSON.stringify(next));
  } catch {
    // A browser that keeps no storage keeps the settings for this visit only.
    held = { raw: readRaw(), settings: next };
  }
  for (const listener of listeners) listener();
}

/** Calls back when the settings change here or in another tab. */
export function subscribeNotificationSettings(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => {
    if (event.key === NOTIFICATION_SETTINGS_KEY) listener();
  };
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', onStorage);
  };
}

export function useNotificationSettings(): NotificationSettings {
  return useSyncExternalStore(subscribeNotificationSettings, getNotificationSettings, () => DEFAULT_NOTIFICATION_SETTINGS);
}
