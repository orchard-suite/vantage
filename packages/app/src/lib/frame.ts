/**
 * The frame's model in the app (VAN-5026): read once, with the first page,
 * and again when something of the reader's moves. Every part of the frame
 * and every page that needs the reader reads it here.
 */
import { useQuery, type QueryClient } from '@tanstack/react-query';
import type { FrameModel } from '../../../hub/src/web/frame-model.ts';
import { builtFor, get, setCsrf } from './api.ts';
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
  setPeople(f.people, f.shell.prefs['names.show'], f.faces, f.accounts);
  setTimeZone(readerZoneOf(f));
  return f;
}

export async function fetchFrame(): Promise<FrameModel> {
  return adopt(await get<FrameModel>(FRAME_PATH));
}

/** The frame; it is always there, seeded from the shell before the app draws. */
export function useFrame(): FrameModel {
  const q = useQuery({ queryKey: FRAME_KEY, queryFn: fetchFrame, staleTime: Infinity });
  if (!q.data) throw new Error('the frame was not seeded before the app drew');
  return q.data;
}

/** Reads the frame again, as after a write that changes what the panel or the rail shows. */
export function refreshFrame(client: QueryClient): Promise<void> {
  return client.invalidateQueries({ queryKey: FRAME_KEY });
}
