/** A burst of changes never sends the hub a pile of page loads at once: one runs, one waits, and the rest join it. */
import { expect, test } from 'bun:test';
import { QueryClient, QueryObserver } from '@tanstack/react-query';
import { reloadPage } from './page-reload.ts';

test('twenty changes while a page loads run one load at a time and two in all, with none cancelled', async () => {
  const client = new QueryClient();
  let open = 0;
  let most = 0;
  let loads = 0;
  let cancelled = 0;
  const ends: (() => void)[] = [];
  const observer = new QueryObserver(client, {
    queryKey: ['page', '/w/shop/work/SHOP-2'],
    queryFn: ({ signal }) =>
      new Promise<number>((done) => {
        loads++;
        most = Math.max(most, ++open);
        signal.addEventListener('abort', () => cancelled++);
        ends.push(() => {
          open--;
          done(loads);
        });
      }),
    staleTime: 30_000,
  });
  const stop = observer.subscribe(() => undefined);
  // The reader's own move is loading when the changes come.
  await Bun.sleep(0);
  expect(loads).toBe(1);
  const asks = Array.from({ length: 20 }, () => reloadPage(client));
  for (let i = 0; i < 3 && ends.length > 0; i++) {
    ends.shift()?.();
    await Bun.sleep(0);
  }
  await Promise.all(asks);
  // The load under way, then one more that began after every change.
  expect(loads).toBe(2);
  expect(most).toBe(1);
  expect(cancelled).toBe(0);
  stop();
});
