/**
 * A moment on a page, as the reader picked to read it (Preferences): the
 * page's own words ("3h ago", "Yesterday") while they keep the relative
 * form, and the day and clock in their form otherwise. The zone is the
 * reader's already (lib/frame.ts sets it). An instant carries its full
 * reading on hover; a calendar day (YYYY-MM-DD) keeps the day it names.
 */
import type { ReactNode } from 'react';
import { formText, whenText } from '../../../hub/src/day.ts';
import { useFrame } from '../lib/frame.ts';

export function Time({ at, title, children }: { readonly at: string; readonly title?: string; readonly children: ReactNode }) {
  const p = useFrame().shell.prefs;
  const form = p['dates.form'];
  const day = /^\d{4}-\d{2}-\d{2}$/.test(at);
  const hover = title ?? (day || Number.isNaN(Date.parse(at)) ? undefined : whenText(at));
  return (
    <time dateTime={at} {...(hover ? { title: hover } : {})}>
      {form === 'relative' || Number.isNaN(Date.parse(at)) ? children : formText(at, form, p['dates.clock'] === '24')}
    </time>
  );
}
