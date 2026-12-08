// upstream: t3code thread.notifications@6242f8283bcbffb3e0535547093687cd05c75127
/**
 * Tells the person when a conversation they are not looking at finishes,
 * fails, or needs them, as T3's thread notification coordinator does: a
 * sound, a notice in the page while it has focus, or a system notification
 * while it does not, as their settings say. The count of unread system
 * notifications shows on the page's icon until the page has focus again. A
 * screen reader hears the same changes, whatever the settings.
 */
import { useEffect, useRef } from 'react';
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import { createLiveRegion } from '../announce/use-live-region.ts';
import { useStableCallback } from '../lib/use-stable-callback.ts';
import { effectiveSnoozed } from '../list/snooze.ts';
import { useConversationList } from '../list/use-list.ts';
import { toastManager } from '../ui/toast.tsx';
import { backgroundSnapshot, nextBackgroundThreadAnnouncement, type BackgroundThreadMemory } from './background-announcement.ts';
import { createThreadNotificationGate, isSnoozedForNotification, type ThreadNotificationKind, type ThreadNotificationObservation } from './gate.ts';
import { getNotificationSettings, subscribeNotificationSettings } from './settings.ts';
import { hasDesktopNotifications, hasNotificationSound, playNotificationSound, setNotificationBadge, threadNotificationTag, unlockNotificationAudio, type NotificationMode } from './sound.ts';

interface NotificationState extends ThreadNotificationObservation {
  readonly raw: ConversationSummary;
}

type ToastId = ReturnType<typeof toastManager.add>;

/** A Sprout conversation as the gate observes it. */
export function observation(c: ConversationSummary): NotificationState {
  const attention = c.state === 'waiting' || c.state === 'failed' ? `${c.stateAt ?? ''}:${c.state}` : null;
  const settled = c.state === 'done';
  const parsed = Date.parse(c.endedAt ?? c.stateAt ?? '');
  return { raw: c, attention, requestId: null, settled, completedAt: settled && Number.isFinite(parsed) ? parsed : null, backgroundWake: false };
}

export function noticeTitle(kind: ThreadNotificationKind, state: ConversationSummary['state']): string {
  return kind === 'completion' ? 'Conversation finished' : state === 'failed' ? 'Conversation failed' : 'Input needed';
}

const isWindows = (): boolean => typeof navigator !== 'undefined' && /^win/i.test(navigator.platform);
const focused = (): boolean => document.visibilityState === 'visible' && document.hasFocus();

function badgeColors() {
  const style = getComputedStyle(document.documentElement);
  return { fill: style.getPropertyValue('--bad-ink').trim(), ink: style.getPropertyValue('--bad-bg').trim(), font: style.getPropertyValue('--font').trim() || 'sans-serif' };
}

const backgroundRegion = createLiveRegion();

/** The region the background announcements are spoken through, outside the list, which hides when it closes. */
export function BackgroundThreadAnnouncer() {
  return <div ref={backgroundRegion.attach} aria-live="polite" className="sr-only" />;
}

export function useConversationNotices(shown: string | null, open: (id: string) => void): void {
  const { conversations, loading } = useConversationList(false);
  const openConversation = useStableCallback(open);
  const shownRef = useRef(shown);
  shownRef.current = shown;

  const machine = useRef<ReturnType<typeof createNotices> | null>(null);
  useEffect(() => {
    const notices = createNotices(() => shownRef.current, openConversation);
    machine.current = notices;
    return () => {
      notices.stop();
      machine.current = null;
    };
  }, [openConversation]);

  useEffect(() => {
    if (!loading) machine.current?.observe(conversations);
  }, [conversations, loading]);

  useEffect(() => machine.current?.opened(shown), [shown]);
}

function createNotices(readShown: () => string | null, open: (id: string) => void) {
  const pending = new Map<string, { readonly id: string; readonly notification: Notification; readonly visitedAtMs: number }>();
  let previous = new Map<string, NotificationState>();
  let memory: BackgroundThreadMemory = new Map();
  let notificationSequence = 0;
  const openToasts = new Map<string, ToastId[]>();

  const visitedAtMs = (c: ConversationSummary) => (c.visitedAt ? Date.parse(c.visitedAt) : Number.NEGATIVE_INFINITY);
  const trackNotification = (c: ConversationSummary, notification: Notification) => {
    const tag = threadNotificationTag(c.id);
    pending.get(tag)?.notification.close();
    pending.set(tag, { id: c.id, notification, visitedAtMs: visitedAtMs(c) });
    setNotificationBadge(pending.size, badgeColors());
  };
  // Visits are only recorded while a window is focused, so a later visit means another tab read it.
  const closeVisitedPending = (c: ConversationSummary) => {
    const tag = threadNotificationTag(c.id);
    const entry = pending.get(tag);
    if (entry === undefined || !(visitedAtMs(c) > entry.visitedAtMs)) return;
    entry.notification.close();
    pending.delete(tag);
    setNotificationBadge(pending.size, badgeColors());
  };
  const forgetToast = (id: string, toastId: ToastId) => {
    const remaining = (openToasts.get(id) ?? []).filter((t) => t !== toastId);
    if (remaining.length === 0) openToasts.delete(id);
    else openToasts.set(id, remaining);
  };
  const closeToasts = (shouldClose: (id: string) => boolean) => {
    for (const [id, toastIds] of openToasts) {
      if (!shouldClose(id)) continue;
      for (const toastId of toastIds) toastManager.close(toastId);
      openToasts.delete(id);
    }
  };
  const clearPending = () => {
    for (const { notification } of pending.values()) notification.close();
    pending.clear();
    setNotificationBadge(0, badgeColors());
  };

  const present = (state: NotificationState, kind: ThreadNotificationKind) => {
    const c = state.raw;
    const { mode, inApp } = getNotificationSettings();
    const title = noticeTitle(kind, c.state);
    if (hasNotificationSound(mode)) void playNotificationSound(kind, () => hasNotificationSound(getNotificationSettings().mode));
    if (inApp && focused() && readShown() !== c.id) {
      const toastId: ToastId = toastManager.add({
        onRemove: (): void => forgetToast(c.id, toastId),
        type: kind === 'completion' ? 'success' : c.state === 'failed' ? 'error' : 'warning',
        title,
        description: c.title,
        data: { hideCopyButton: true },
        actionProps: {
          children: 'Open conversation',
          onClick: () => {
            toastManager.close(toastId);
            open(c.id);
          },
        },
      });
      openToasts.set(c.id, [...(openToasts.get(c.id) ?? []), toastId]);
      return;
    }
    if (!hasDesktopNotifications(mode) || focused() || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    const windows = isWindows();
    const tag = threadNotificationTag(c.id);
    try {
      const notification = new Notification(title, {
        body: c.title,
        // Windows closes a toast that reuses a tag as soon as it shows, so its click never fires;
        // trackNotification closes the conversation's previous one instead.
        tag: windows ? `${tag}-${(notificationSequence += 1)}` : tag,
        silent: true,
        // Windows drops clicks after a toast moves into Notification Center.
        requireInteraction: kind === 'completion' && windows,
      });
      trackNotification(c, notification);
      notification.addEventListener('click', () => {
        notification.close();
        window.focus();
        open(c.id);
      });
    } catch {
      // Some browsers expose Notification but reject desktop presentation.
    }
  };

  const gate = createThreadNotificationGate<string>((id, kind) => {
    const state = previous.get(id);
    if (state) present(state, kind);
  });

  const observe = (conversations: readonly ConversationSummary[]) => {
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    // A side chat has no row of its own; it shows beside its conversation.
    const listed = conversations.filter((c) => !c.side);
    const spoken = nextBackgroundThreadAnnouncement(memory, listed.map((c) => backgroundSnapshot(c, now)), readShown());
    memory = spoken.memory;
    if (spoken.announcement !== null) backgroundRegion.announce(spoken.announcement);

    const { mode, inApp } = getNotificationSettings();
    if (mode === 'off' && !inApp) {
      previous = new Map();
      gate.clear();
      return;
    }
    const next = new Map<string, NotificationState>();
    const changed: Array<[NotificationState | undefined, NotificationState]> = [];
    for (const c of listed) {
      const prior = previous.get(c.id);
      if (prior?.raw === c) {
        next.set(c.id, prior);
        continue;
      }
      const state = observation(c);
      next.set(c.id, state);
      changed.push([prior, state]);
      closeVisitedPending(c);
    }
    previous = next;
    gate.retain(new Set(next.keys()));
    for (const [prior, state] of changed) {
      gate.observe(state.raw.id, prior, state, {
        archived: state.raw.settledAt !== undefined,
        quiet: false,
        snoozed: isSnoozedForNotification(state.raw, state.completedAt, nowMs) || effectiveSnoozed(state.raw, { now }),
      });
    }
  };

  // Listeners that only exist for some notification modes, rebuilt when the mode changes.
  let appliedMode: NotificationMode | null = null;
  let stopModeListeners = () => {};
  const applyMode = () => {
    const { mode, inApp } = getNotificationSettings();
    if (mode === 'off' && !inApp) closeToasts(() => true);
    if (mode === appliedMode) return;
    appliedMode = mode;
    stopModeListeners();
    clearPending();
    const stops: Array<() => void> = [];
    if (hasDesktopNotifications(mode)) {
      window.addEventListener('focus', clearPending);
      stops.push(() => {
        window.removeEventListener('focus', clearPending);
        clearPending();
      });
    }
    if (hasNotificationSound(mode)) {
      document.addEventListener('pointerdown', unlockNotificationAudio);
      document.addEventListener('keydown', unlockNotificationAudio);
      stops.push(() => {
        document.removeEventListener('pointerdown', unlockNotificationAudio);
        document.removeEventListener('keydown', unlockNotificationAudio);
      });
    }
    stopModeListeners = () => {
      for (const stop of stops) stop();
    };
  };
  const unsubscribeSettings = subscribeNotificationSettings(applyMode);
  applyMode();

  return {
    observe,
    /** Opening a conversation closes its notices. */
    opened(id: string | null) {
      if (id !== null) closeToasts((key) => key === id);
    },
    stop() {
      unsubscribeSettings();
      stopModeListeners();
      gate.clear();
      closeToasts(() => true);
    },
  };
}
