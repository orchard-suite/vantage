/**
 * Reading the page shown again, one reload at a time (VANW-2162). Every
 * reason to read it again (a word on the reader's stream, an act they
 * pressed, a title that moved) comes here. While one reload is under way a
 * second waits behind it, and every later ask joins that second one: however
 * many changes arrive, the hub answers at most one load of the page and has
 * one more queued. A reload is never cancelled to start another, since the
 * browser letting go of a request does not stop the hub working on it.
 */
import type { QueryClient } from '@tanstack/react-query';

const lines = new WeakMap<QueryClient, { next?: Promise<void> | undefined }>();

/** Reads the page shown again, after the load under way if there is one; resolves once a load that began after the ask has ended. */
export function reloadPage(client: QueryClient): Promise<void> {
  let line = lines.get(client);
  if (!line) lines.set(client, (line = {}));
  const l = line;
  // With nothing under way, a fetch starts now; with a fetch under way, the call joins it, never cancels it.
  const load = (): Promise<void> => client.invalidateQueries({ queryKey: ['page'] }, { cancelRefetch: false });
  if (l.next) return l.next;
  if (client.isFetching({ queryKey: ['page'] }) === 0) return load();
  // A load under way began before the ask: the next waits for it, and every ask until it starts joins it.
  const next = load()
    .catch(() => undefined)
    .then(() => {
      l.next = undefined;
      return load();
    });
  l.next = next;
  return next;
}
