/**
 * What a new chat offers a person on their first day (VAN-5021 point 19):
 * the organization's note, and a few things to try. Once their first day
 * is over the hub answers none, and the new chat shows its heading.
 */
import { useEffect, useMemo, useState } from 'react';
import { firstDayPath, type FirstDay } from '../../../../hub/src/sprout/paths.ts';
import { get } from '../../lib/api.ts';
import type { Starters } from './starters.tsx';

let reading: Promise<FirstDay> | undefined;

/** Read once for each page; a read that fails is tried again by the next new chat. */
export const readFirstDay = (): Promise<FirstDay> =>
  (reading ??= get<FirstDay>(firstDayPath).catch((e: unknown) => {
    reading = undefined;
    throw e;
  }));

/** The offer for this new chat; none while it is not one, after the first day, and where its host reads none. */
export function useFirstDay(isNew: boolean, agent: string, read: (() => Promise<FirstDay>) | undefined): Starters | undefined {
  const [day, setDay] = useState<FirstDay>();
  useEffect(() => {
    if (!isNew || !read) return;
    let live = true;
    read().then(
      (d) => live && Array.isArray(d?.try) && setDay(d),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [isNew, read]);
  return useMemo(() => (day?.try.length ? { headline: `Hello. I am ${agent}.`, reads: day.welcome ?? 'Ask in your own words. A few things to try first:', rows: day.try.map((t, i) => ({ id: `try-${i + 1}`, title: t, gives: '', prompt: t })) } : undefined), [day, agent]);
}
