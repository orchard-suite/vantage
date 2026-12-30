/** A page that shows this minute, read again on its own while someone looks at it: on a clock, and each time its stream says it moved. */
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { openStream } from '../../lib/door.ts';
import type { EventStream } from '../../lib/event-stream.ts';
import { reloadPage } from '../../lib/page-reload.ts';

export function useAgain(seconds: number | undefined, live: string | undefined): void {
  const client = useQueryClient();
  useEffect(() => {
    if (!seconds) return;
    let stream: EventStream | null = null;
    const read = (): void => {
      if (document.visibilityState === 'visible') void reloadPage(client);
    };
    // An open stream says someone looks, so a page nobody sees holds none.
    const listen = (): void => {
      if (!live) return;
      if (document.visibilityState !== 'visible') {
        stream?.close();
        stream = null;
      } else if (!stream) {
        stream = openStream(live);
        stream?.addEventListener('moved', read);
      }
    };
    // Back from another tab, what stands here may be minutes old.
    const back = (): void => {
      listen();
      read();
    };
    listen();
    const timer = setInterval(read, seconds * 1000);
    document.addEventListener('visibilitychange', back);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', back);
      stream?.close();
    };
  }, [client, seconds, live]);
}
