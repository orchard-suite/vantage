/** A page that shows this minute, read again on its own while someone looks at it. */
import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { reloadPage } from '../../lib/page-reload.ts';

export function useAgain(seconds: number | undefined): void {
  const client = useQueryClient();
  useEffect(() => {
    if (!seconds) return;
    const read = (): void => {
      if (document.visibilityState === 'visible') void reloadPage(client);
    };
    const timer = setInterval(read, seconds * 1000);
    // Back from another tab, what stands here may be minutes old.
    document.addEventListener('visibilitychange', read);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', read);
    };
  }, [client, seconds]);
}
