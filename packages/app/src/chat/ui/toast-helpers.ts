// upstream: t3code kit.controls@7c6d78336c9655ac43953bbe0d82c0fa165269a2
/** Ready-made toasts: one whose action sits on its own row, and the "Failed to copy" notice beside a copy button. */
import type { ToastManagerAddOptions } from '@base-ui/react/toast';
import type { ComponentPropsWithoutRef, ReactNode, RefObject } from 'react';
import { anchoredToastManager, type ToastData } from './toast.tsx';

export const ANCHORED_COPY_TOAST_TIMEOUT_MS = 1000;

export type StackedToastOptions = {
  type: 'error' | 'warning' | 'success' | 'info' | 'loading';
  title: ReactNode;
  description?: ReactNode;
  timeout?: number;
  priority?: 'low' | 'high';
  actionProps?: ComponentPropsWithoutRef<'button'>;
  actionVariant?: ToastData['actionVariant'];
  data?: Omit<ToastData, 'actionLayout'>;
};

/** A toast whose action sits on its own row under the words, for a long title or a long button. */
export function stackedToast(options: StackedToastOptions): ToastManagerAddOptions<ToastData> {
  const { type, title, description, timeout, priority, actionProps, actionVariant, data } = options;
  const merged: ToastData = { ...data, actionLayout: 'stacked-end' };
  if (actionVariant !== undefined) merged.actionVariant = actionVariant;
  const payload: ToastManagerAddOptions<ToastData> = { type, title, data: merged };
  if (description !== undefined) payload.description = description;
  if (timeout !== undefined) payload.timeout = timeout;
  if (priority !== undefined) payload.priority = priority;
  if (actionProps !== undefined) payload.actionProps = actionProps;
  return payload;
}

export function showAnchoredCopyErrorToast(ref: RefObject<HTMLButtonElement | null>, error: Error): void {
  if (!ref.current) return;
  anchoredToastManager.add({ type: 'error', positionerProps: { anchor: ref.current }, title: 'Failed to copy', description: error.message });
}
