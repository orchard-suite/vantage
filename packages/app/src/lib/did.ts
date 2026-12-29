/**
 * Tells the hub a person did something no other record shows, for their
 * badges (VAN-5101). It never holds up what they were doing: one that does
 * not reach the hub is noted the next time they do it.
 */
import type { DoorDeed } from '../../../hub/src/badges/did.ts';
import { send } from './api.ts';

const told = new Set<DoorDeed>();

export function didIt(deed: DoorDeed): void {
  if (told.has(deed)) return;
  told.add(deed);
  send('POST', '/api/v1/badges/did', { deed }).catch(() => told.delete(deed));
}
