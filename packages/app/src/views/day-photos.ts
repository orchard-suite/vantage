/**
 * Colleagues' photos for the day's mail: asked once for the ids a day hands
 * out, in one read, and held by the page for as long as it is open. A face
 * with no photo, or one still on its way, draws its initials.
 */
import { useQuery } from '@tanstack/react-query';
import { get } from '../lib/api.ts';
import type { Activity } from '../../../hub/src/day/activity.ts';

/** The most photos one read asks for, as the hub takes them. */
const AT_ONCE = 40;

/** Each photo id of the day's mail, in and sent, by data URL; a missing or null one draws initials. */
export function usePhotos(mail: readonly Activity[]): ReadonlyMap<string, string | null> {
  const ids = [...new Set(mail.flatMap((a) => (a.photo ? [a.photo] : [])))].sort().slice(0, AT_ONCE);
  const got = useQuery({
    queryKey: ['day-photos', ids.join(',')],
    queryFn: ({ signal }) => get<{ photos: Record<string, string | null> }>(`/api/v1/day/photos?ids=${ids.join(',')}`, signal),
    enabled: ids.length > 0,
    staleTime: Infinity,
    gcTime: 3_600_000,
    retry: false,
    placeholderData: (before) => before,
  });
  for (const [id, url] of Object.entries(got.data?.photos ?? {})) seen.set(id, url);
  return seen;
}

/** Every photo the page has read, by photo id: a card shows the face its mark showed. */
const seen = new Map<string, string | null>();

/** One colleague's photo, when the page has read it. */
export const photoOf = (id: string | undefined): string | undefined => (id ? seen.get(id) ?? undefined : undefined);
