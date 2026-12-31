/** A workspace's profile as an agent reads it in the workspace's outline (VAN-2015). */
import type { Db } from '../db/db.ts';
import { audienceLines } from './access.ts';
import { holdsAt, LEVELS, levelOf } from './level.ts';
import { everyoneArea } from '../areas/area.ts';
import { areaDefinition, definitionText } from '../areas/definitions.ts';

/** At most this many grants are named; the rest are counted. */
const AUDIENCE_MAX = 12;

/**
 * The lines of a workspace's profile an agent places things by: its level
 * and what that holds, its work kind, and who reads it. Its owner, program,
 * registries, and kinds are the outline's other lines.
 */
export async function profileLines(db: Db, ws: { readonly id: string; readonly org_id: string; readonly kind: string; readonly level: string | null; readonly work_kind: string | null; readonly area_name: string | null; readonly owner_user_id: string | null }): Promise<string[]> {
  const level = levelOf(ws.level);
  const fits = LEVELS.slice(0, LEVELS.indexOf(level) + 1).join(' or ');
  const wide = everyoneArea(ws);
  const out = [`level: ${level}${ws.level === null ? ' (states none)' : ''}, ${holdsAt(ws, level)}${wide ? '' : `; a thing goes here only when it is ${fits} (VAN-2015)`}`];
  if (ws.work_kind) out.push(`work kind: ${ws.work_kind}; its work is filed there (outline ${ws.work_kind})`);
  const audience = ws.owner_user_id !== null && ws.kind !== 'team' ? ['its owner alone'] : await audienceLines(db, ws.id);
  const shown = audience.slice(0, AUDIENCE_MAX);
  out.push(`audience: ${shown.join('; ') || 'nobody but admins'}${audience.length > shown.length ? `; and ${audience.length - shown.length} more` : ''}`);
  // An area of a space says what it holds, so an agent sorts a thing before it moves it in (VAN-2040).
  if (wide) out.push('holds: what its space has for everyone. An author of the space moves a thing in, saying why (message, or why on an item), and never one marked sensitive or from a restricted place (VAN-2033). A move here lets the whole organization read it');
  else if (ws.kind === 'area' && ws.owner_user_id === null && ws.area_name) {
    const d = await areaDefinition(db, ws.org_id, ws.area_name);
    out.push(`holds: ${d ? definitionText(d) : `${ws.area_name} has no definition, so it takes nothing in`}. A thing stays in its space unless it surely must be hidden; a move in names its kind as as`);
  }
  return out;
}
