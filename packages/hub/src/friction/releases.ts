/**
 * The hub's releases, kept as they first run (VAN-3196), so a number that
 * turns the wrong way after one names it.
 */
import type { Db } from '../db/db.ts';
import { HUB_VERSION } from '../version.ts';

/** Keeps the release this process runs, at the first time any process ran it. */
export async function keepRelease(db: Db, version = HUB_VERSION): Promise<void> {
  if (version === 'unknown') return;
  await db.query('insert into hub_releases (version) values ($1) on conflict do nothing', [version]);
}
