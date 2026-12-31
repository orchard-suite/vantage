/**
 * Which release lays the hub's kinds over their bases (VAN-3179). While a
 * release rolls out, processes of the one before it still start and run,
 * and each would lay every kind its own way over the new one's. So a
 * release claims the kinds as it begins to start, and a process of any
 * other release leaves them. The last to begin wins, never the highest
 * version: a hub taken back to an older release lays its kinds again.
 */
import type { Db } from '../db/db.ts';
import { HUB_VERSION } from '../version.ts';

/** Claims the kinds for this release, unless one that began later holds them. */
export async function claimKinds(db: Db, started: Date, version = HUB_VERSION): Promise<void> {
  await db.query(
    `insert into kind_layer (version, started) values ($1, $2)
     on conflict (one) do update set version = excluded.version, started = excluded.started where kind_layer.started < excluded.started`,
    [version, started],
  );
}

/** Whether this release still lays the kinds. A claim waits for the transaction that asked, so nothing it writes lands after the next release has read. */
export async function laysKinds(tx: Db, version = HUB_VERSION): Promise<boolean> {
  const [held] = await tx.query<{ version: string }>('select version from kind_layer for share');
  return held === undefined || held.version === version;
}
