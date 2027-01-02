/**
 * Says the reader has an item's card in front of them, so the hub sends
 * them no notice of what they just watched (ORC-0069 point 9): while the
 * page shows and holds the keyboard, again every BEAT_MS, and once when
 * they look away or leave.
 */
import { useEffect } from 'react';
import { BEAT_MS, ON_PAGE_PATH } from '../../../hub/src/web/app-paths.ts';
import { csrfToken } from './api.ts';
import { hubFetch } from './door.ts';

function post(what: Readonly<Record<string, string | boolean>>): void {
  const token = csrfToken();
  // It outlives the page, so the last word lands as the tab closes. A beat that is lost costs one notice at most.
  void hubFetch(ON_PAGE_PATH, { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json', ...(token ? { 'x-csrf-token': token } : {}) }, body: JSON.stringify(what) }).catch(() => undefined);
}

const say = (what: Readonly<Record<string, string>>, on: boolean): void => post({ ...what, on });

/** How often someone at a desk says so. */
const AT_DESK_MS = 120_000;

/** `of`: the item, or the conversation that works one; null while the page shows neither. */
export function useOnPage(of: 'item' | 'conversation', id: string | null): void {
  useEffect(() => {
    if (id === null) return;
    let here = false;
    const look = (): void => {
      const now = document.visibilityState === 'visible' && document.hasFocus();
      if (now || here) say({ [of]: id }, now);
      here = now;
    };
    const leave = (): void => {
      if (here) say({ [of]: id }, false);
      here = false;
    };
    look();
    const beat = setInterval(look, BEAT_MS);
    document.addEventListener('visibilitychange', look);
    window.addEventListener('focus', look);
    window.addEventListener('blur', look);
    window.addEventListener('pagehide', leave);
    return () => {
      clearInterval(beat);
      document.removeEventListener('visibilitychange', look);
      window.removeEventListener('focus', look);
      window.removeEventListener('blur', look);
      window.removeEventListener('pagehide', leave);
      leave();
    };
  }, [of, id]);
}

/** Someone who works a service desk says they are here while any page of the hub shows, so their desk sees who is there. */
export function useAtDesk(on: boolean): void {
  useEffect(() => {
    if (!on) return;
    const look = (): void => {
      if (document.visibilityState === 'visible') post({ desk: true });
    };
    look();
    const beat = setInterval(look, AT_DESK_MS);
    document.addEventListener('visibilitychange', look);
    return () => {
      clearInterval(beat);
      document.removeEventListener('visibilitychange', look);
    };
  }, [on]);
}
