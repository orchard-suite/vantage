/**
 * Where the work is: the one part of a stack that changes in a
 * conversation. A space's layer, then its area's, load as the conversation
 * opens there, else as its work first goes there: they come with the answer
 * of the hub tool that read or wrote something in it (mcp/where.ts), or,
 * for what no tool of the hub's touches, with the plugin's hook as a
 * session enters a repository the estate maps to it (`POST /session/where`). Each is said once in a conversation, and
 * again after a compaction takes it (`run_layers`). Entering a department's
 * space brings that space's layer, never the department's own.
 */
import type { AppContext } from '../context.ts';
import { workspaceRole, type WorkspaceRow } from '../authz.ts';
import type { Principal } from '../auth/principal.ts';
import { HOSTED_RUN } from '../auth/principal.ts';
import { markedRun } from '../areas/mark.ts';
import type { Db } from '../db/db.ts';
import { shared } from '../shared/held.ts';
import { workspaceById } from '../workspace-by-id.ts';
import { liveLayer, workspaceLayer } from './layers.ts';
import type { StackPart } from './stack-text.ts';

type Place = Pick<WorkspaceRow, 'id' | 'slug' | 'kind' | 'area_of' | 'owner_user_id'>;

/** A place's own layer, and the space or area it is. */
export interface WherePart extends StackPart {
  readonly workspaceId: string;
}

/** The space, then its area, a workspace stands for. A person's own space has no layer: what they wrote for themself is their own. */
async function placesOf(db: Db, ws: Place): Promise<Place[]> {
  if (ws.kind === 'personal' || (ws.kind === 'area' && ws.owner_user_id !== null)) return [];
  if (!ws.area_of) return [ws];
  const space = await workspaceById(db, ws.area_of);
  return space ? [space, ws] : [ws];
}

/** A place's live layer. Every call that touches a space asks for it, and it changes only as somebody saves one, so the process holds it. */
const placeLayer = (db: Db, orgId: string, id: string): ReturnType<typeof liveLayer> => shared(db, orgId, ['layers'], `place layer\n${id}`, () => liveLayer(db, orgId, workspaceLayer(id)));

/** The layers of a place, its space's first: those that say something and `reader` may open. A job reads those of the place it is installed in, as no reader. */
export async function whereParts(ctx: Pick<AppContext, 'db'>, orgId: string, workspaceId: string, reader: Principal | undefined): Promise<WherePart[]> {
  const ws = await workspaceById(ctx.db, workspaceId);
  if (!ws || ws.org_id !== orgId || ws.disabled_at) return [];
  const out: WherePart[] = [];
  for (const at of await placesOf(ctx.db, ws)) {
    // A space the reader may not open says nothing: its words are its owners' to show.
    if (reader && !(await workspaceRole(ctx.db, reader, at.id))) continue;
    const live = await placeLayer(ctx.db, orgId, at.id);
    if (live.text.trim()) out.push({ layer: at.kind === 'area' ? 'area' : 'space', name: at.slug, version: String(live.version), text: live.text.trim(), workspaceId: at.id });
  }
  return out;
}

/** The run a conversation's layers are kept under: the hosted conversation it is, else the session the call names. */
export const layerRun = (p: Pick<Principal, 'run' | 'session' | 'conversation'>): string | undefined => {
  const run = markedRun(p);
  return p.conversation && (!run || !p.run) ? `${HOSTED_RUN}${p.conversation}` : run;
};

/** Marks a conversation as holding these layers; answers the ones it did not. */
export async function nowHolds(db: Db, orgId: string, run: string, parts: readonly WherePart[]): Promise<WherePart[]> {
  if (!parts.length) return [];
  const rows = await db.query<{ workspace_id: string }>(
    `insert into run_layers (org_id, run, workspace_id) select $1, $2, w from unnest($3::text[]) w on conflict do nothing returning workspace_id`,
    [orgId, run, parts.map((x) => x.workspaceId)],
  );
  const fresh = new Set(rows.map((r) => r.workspace_id));
  return parts.filter((x) => fresh.has(x.workspaceId));
}

/** A session opens with these layers in its own instructions; what an earlier session of it opened with is gone. */
export async function opensWith(db: Db, orgId: string, run: string, parts: readonly WherePart[]): Promise<void> {
  const ids = parts.map((x) => x.workspaceId);
  await db.query('delete from run_layers where org_id = $1 and run = $2 and stays and not workspace_id = any($3::text[])', [orgId, run, ids]);
  if (ids.length) await db.query('insert into run_layers (org_id, run, workspace_id, stays) select $1, $2, w, true from unnest($3::text[]) w on conflict (org_id, run, workspace_id) do update set stays = true', [orgId, run, ids]);
}

/** A compaction took what the conversation heard along the way: all but what its session's own instructions hold is said again as its work next goes there. */
export async function compacted(db: Db, orgId: string, run: string): Promise<void> {
  await db.query('delete from run_layers where org_id = $1 and run = $2 and not stays', [orgId, run]);
}

/** A subagent heard them in a context of its own, which its parent never sees: what was first said since it began is said again to its parent. */
export async function heardApart(db: Db, orgId: string, run: string, since: Date): Promise<void> {
  await db.query('delete from run_layers where org_id = $1 and run = $2 and not stays and at >= $3', [orgId, run, since]);
}

/** A subagent's own context, under its session's run. */
export const apart = (run: string, agent: string): string => `${run}/${agent}`;

/** A subagent ended, and its context with it. */
export async function leftApart(db: Db, orgId: string, run: string, agent: string): Promise<void> {
  await db.query('delete from run_layers where org_id = $1 and run = $2', [orgId, apart(run, agent)]);
}

/** Every layer a conversation holds, in the order it heard them, each as it reads now and may still be read. */
export async function heldParts(ctx: Pick<AppContext, 'db'>, p: Principal, run: string): Promise<WherePart[]> {
  const rows = await ctx.db.query<{ workspace_id: string }>('select l.workspace_id from run_layers l join workspaces w on w.id = l.workspace_id where l.org_id = $1 and l.run = $2 order by l.at, w.area_of is not null, w.slug', [p.orgId, run]);
  const parts = new Map<string, WherePart>();
  for (const { workspace_id } of rows) for (const x of await whereParts(ctx, p.orgId, workspace_id, p)) parts.set(x.workspaceId, x);
  const held = new Set(rows.map((r) => r.workspace_id));
  return [...parts.values()].filter((x) => held.has(x.workspaceId));
}
