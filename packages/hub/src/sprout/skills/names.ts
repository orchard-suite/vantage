/**
 * The names Sprout calls skills by (VAN-5042 point 16): `<plugin>:<name>`,
 * where the plugin is a marketplace plugin's name, `estate` for the
 * estate's own skills, or a workspace's slug. One name is one source, so
 * the work log says where each skill came from by its name alone.
 */
import type { Db } from '../../db/db.ts';
import type { SproutConfig } from '../settings.ts';

/** The estate's own skills, written by its admins or promoted from a workspace. */
export const ESTATE = 'estate';
/** Names a source may not take: the estate's own, and Vantage's. */
const RESERVED = new Set([ESTATE, 'vantage']);

/** Why no source may use a name, or undefined when one may. */
export function reservedName(name: string): string | undefined {
  return RESERVED.has(name) ? `${name} is the name of ${name === ESTATE ? "the estate's own skills" : "Vantage's own"}` : undefined;
}

/** Why a marketplace plugin may not use a name, or undefined when it may. */
export async function namespaceTaken(db: Db, orgId: string, name: string, config: SproutConfig): Promise<string | undefined> {
  const reserved = reservedName(name);
  if (reserved) return reserved;
  if (!config.workspaces.size) return undefined;
  const ws = await db.query<{ slug: string }>('select slug from workspaces where org_id = $1 and slug = $2 and id = any($3::text[])', [orgId, name, [...config.workspaces]]);
  return ws.length ? `the workspace ${name} writes skills under that name` : undefined;
}
