/**
 * An organization's settings: one JSON object on its row, a key for each
 * part of the hub that keeps one. Every read and write goes through here, so
 * each change is marked for the charts beside a release (VAN-6005).
 */
import { once } from './load/loader.ts';
import type { Db } from './db/db.ts';
import { maybe } from './db/db.ts';
import { markSettingsChange } from './metrics.ts';

/** The value kept under `key`, or undefined when the organization set none. */
export async function orgSetting(db: Db, orgId: string, key: string): Promise<unknown> {
  // One read of the whole object a request answers every key. Never held by the process: a request's statements wait on
  // the database budgets kept here, and a held fact waits on a statement.
  const row = await once(`org-settings\n${orgId}`, ['orgs'], () => maybe<{ settings: Record<string, unknown> | null }>(db, 'select settings from orgs where id = $1', [orgId]));
  return row?.settings?.[key] ?? undefined;
}

/** Keeps `value` under `key`, leaving every other key as it is. */
export async function setOrgSetting(db: Db, orgId: string, key: string, value: unknown): Promise<void> {
  await db.query("update orgs set settings = jsonb_set(coalesce(settings, '{}'::jsonb), array[$2], $3::jsonb) where id = $1", [orgId, key, JSON.stringify(value)]);
  markSettingsChange(key);
}
