/**
 * The frame's model in the app (VAN-5026): read once, with the first page,
 * and again when something of the reader's moves. Every part of the frame
 * and every page that needs the reader reads it here.
 */
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { FrameModel } from '../../../hub/src/web/frame-model.ts';
import { getUnlessHeld, setCsrf } from './api.ts';
import { builtFor, knowsFrame, updated } from './release.ts';
import { setPeople } from './people.ts';
import { setTimeZone } from '../../../hub/src/day.ts';
import { FRAME_PATH } from '../../../hub/src/web/app-paths.ts';

export type { FrameModel };

export const FRAME_KEY = ['frame'] as const;


/** The zone the reader's times read in: the hub's, the one they picked, or their device's. */
export function readerZoneOf(f: FrameModel): string {
  const picked = f.shell.prefs['time.zone'];
  const z = picked === 'hub' ? f.zone : picked;
  return z === 'device' ? Intl.DateTimeFormat().resolvedOptions().timeZone : z;
}

/** Takes in a frame: its token for writes, its names and faces, the reader's time zone, which every time the app draws reads in, and the first frame's release. */
export function adopt(f: FrameModel): FrameModel {
  builtFor(f.version);
  setCsrf(f.csrf);
  setPeople(f.people, f.shell.prefs['names.show'], f.faces, f.accounts, f.user.id);
  setTimeZone(readerZoneOf(f));
  return f;
}

/**
 * Reads the frame, sending the version of the one shown: an unchanged frame comes back as nothing, and the one shown
 * stays (VAN-3123). One another release of the hub answered in a shape this app's code does not know is not taken in:
 * the frame shown stays, and the reader is told it stopped updating.
 */
export async function fetchFrame(shown?: FrameModel): Promise<FrameModel> {
  const f = await getUnlessHeld<FrameModel>(FRAME_PATH, shown?.tag);
  if (!f) return shown!;
  const kept = shown !== undefined && !knowsFrame(f);
  updated('frame', !kept);
  return kept ? shown : adopt(f);
}

/** The frame; it is always there, seeded from the shell before the app draws. */
export function useFrame(): FrameModel {
  const client = useQueryClient();
  const q = useQuery({ queryKey: FRAME_KEY, queryFn: () => fetchFrame(client.getQueryData<FrameModel>(FRAME_KEY)), staleTime: Infinity });
  if (!q.data) throw new Error('the frame was not seeded before the app drew');
  return q.data;
}

/** Reads the frame again, as after a write that changes what the panel or the rail shows. */
export function refreshFrame(client: QueryClient): Promise<void> {
  return client.invalidateQueries({ queryKey: FRAME_KEY });
}
