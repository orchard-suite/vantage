/**
 * Sprout's instructions in layers (VAN-5042 points 14 and 15, VAN-5046).
 * The kernel lives in code (instructions.ts). Above the person sit three
 * kinds of layer kept here, every version of each: the estate's, each
 * persona's, and each domain's, which only an admin changes, and each
 * workspace's, which its owners change. A domain's layer reaches the people
 * who hold the Toolshed pack of its name (ORC-0080 point 7). Every saved version is live at once, and no check runs:
 * the next session that starts reads it. Going back is one more save.
 */
import type { Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';

/** How long one layer's text may be. */
export const LAYER_MAX = 8000;

export type LayerState = 'live' | 'past';

/** Which layer: the estate's when all are null, else one workspace's, one persona's, or one domain's. */
export interface LayerKey {
  readonly workspaceId: string | null;
  readonly persona: string | null;
  readonly domain: string | null;
}

export const ESTATE: LayerKey = { workspaceId: null, persona: null, domain: null };
export const workspaceLayer = (workspaceId: string): LayerKey => ({ workspaceId, persona: null, domain: null });
export const personaLayer = (persona: string): LayerKey => ({ workspaceId: null, persona, domain: null });
export const domainLayer = (domain: string): LayerKey => ({ workspaceId: null, persona: null, domain });

export interface LayerRow {
  readonly id: string;
  readonly org_id: string;
  readonly workspace_id: string | null;
  readonly persona: string | null;
  readonly domain: string | null;
  readonly version: number;
  readonly text: string;
  /** What Sprout goes by under this version of a persona; empty is Sprout, as every other layer's is. */
  readonly called: string;
  readonly author_id: string | null;
  readonly author: string | null;
  readonly state: LayerState;
  readonly created_at: Date;
  readonly settled_at: Date | null;
}

const COLUMNS = "l.id, l.org_id, l.workspace_id, l.persona, l.domain, l.version, l.text, l.called, l.author_id, coalesce(u.email, u.display_name, u.subject) as author, l.state, l.created_at, l.settled_at";
const FROM = 'sprout_layers l left join users u on u.id = l.author_id';
const SAME = 'l.org_id = $1 and l.workspace_id is not distinct from $2 and l.persona is not distinct from $3 and l.domain is not distinct from $4';
const keyOf = (k: LayerKey): [string | null, string | null, string | null] => [k.workspaceId, k.persona, k.domain];

/** Every version of one layer, newest first. */
export async function layerVersions(db: Db, orgId: string, key: LayerKey, limit = 50): Promise<LayerRow[]> {
  return db.query<LayerRow>(`select ${COLUMNS} from ${FROM} where ${SAME} order by l.version desc limit $5`, [orgId, ...keyOf(key), limit]);
}

/** A layer's live version, its text, and the name a persona gives; version 0 and no text when none is live. */
export async function liveLayer(db: Db, orgId: string, key: LayerKey): Promise<{ version: number; text: string; called: string }> {
  const row = (await db.query<{ version: number; text: string; called: string }>(`select l.version, l.text, l.called from sprout_layers l where ${SAME} and l.state = 'live'`, [orgId, ...keyOf(key)]))[0];
  return row ?? { version: 0, text: '', called: '' };
}

/** Each domain with a live layer that says something, by name, with its version and text. */
export async function liveDomains(db: Db, orgId: string): Promise<Map<string, { version: number; text: string }>> {
  const rows = await db.query<{ domain: string; version: number; text: string }>("select domain, version, text from sprout_layers where org_id = $1 and domain is not null and state = 'live' and text <> '' order by domain", [orgId]);
  return new Map(rows.map((r) => [r.domain, { version: r.version, text: r.text }]));
}

/** The live version of each persona that has one, by name, and the name it gives Sprout. */
export async function livePersonas(db: Db, orgId: string): Promise<Map<string, { version: number; called: string }>> {
  const rows = await db.query<{ persona: string; version: number; called: string }>("select persona, version, called from sprout_layers where org_id = $1 and persona is not null and state = 'live'", [orgId]);
  return new Map(rows.map((r) => [r.persona, { version: r.version, called: r.called }]));
}

/** The live text of the estate's layer and of each workspace named that has one. */
export async function liveLayers(db: Db, orgId: string, workspaceIds: readonly string[]): Promise<{ estate: string; workspaces: { id: string; slug: string; name: string; text: string }[] }> {
  const rows = await db.query<{ workspace_id: string | null; slug: string | null; name: string | null; text: string }>(
    `select l.workspace_id, w.slug, w.name, l.text from sprout_layers l left join workspaces w on w.id = l.workspace_id
      where l.org_id = $1 and l.state = 'live' and l.text <> '' and l.persona is null and l.domain is null and (l.workspace_id is null or l.workspace_id = any($2::text[])) order by w.slug nulls first`,
    [orgId, [...workspaceIds]],
  );
  return {
    estate: rows.find((r) => r.workspace_id === null)?.text ?? '',
    workspaces: rows.flatMap((r) => (r.workspace_id ? [{ id: r.workspace_id, slug: r.slug ?? '', name: r.name ?? '', text: r.text }] : [])),
  };
}

/** What saving a text did. */
export interface Saved {
  readonly version: number;
  /** Nothing changed: the text is the live one. */
  readonly same: boolean;
}

/** Makes `id` the layer's live version, and its live one before it past. */
async function goLive(tx: Db, orgId: string, key: LayerKey, id: string): Promise<void> {
  await tx.query(`update sprout_layers l set state = 'past' where ${SAME} and l.state = 'live' and l.id <> $5`, [orgId, ...keyOf(key), id]);
  await tx.query("update sprout_layers set state = 'live', settled_at = coalesce(settled_at, now()) where id = $1", [id]);
}

/** Saves a new version of a layer, live at once; saving the live text again changes nothing. `called` is the name a persona gives Sprout; absent keeps the live one's. */
export async function saveLayer(db: Db, orgId: string, key: LayerKey, text: string, authorId: string | null, called?: string): Promise<Saved> {
  return db.transaction(async (tx) => {
    // One writer of a layer at a time, so two saves never take the same version.
    await tx.query('select pg_advisory_xact_lock(hashtext($1))', [`sprout-layer:${orgId}:${key.workspaceId ?? ''}:${key.persona ?? ''}:${key.domain ?? ''}`]);
    const rows = await tx.query<{ version: number; text: string; called: string; state: LayerState }>(`select l.version, l.text, l.called, l.state from sprout_layers l where ${SAME} order by l.version desc`, [orgId, ...keyOf(key)]);
    const live = rows.find((r) => r.state === 'live');
    const name = called ?? live?.called ?? '';
    if ((live?.text ?? '') === text && (live?.called ?? '') === name) return { version: live?.version ?? 0, same: true };
    const version = (rows[0]?.version ?? 0) + 1;
    const id = `lyr_${randomId()}`;
    await tx.query("insert into sprout_layers (id, org_id, workspace_id, persona, domain, version, text, called, author_id, state) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'past')", [id, orgId, key.workspaceId, key.persona, key.domain, version, text, name, authorId]);
    await goLive(tx, orgId, key, id);
    return { version, same: false };
  });
}

/** The text of one version, for going back to it. */
export async function layerVersion(db: Db, orgId: string, key: LayerKey, version: number): Promise<LayerRow | undefined> {
  return (await db.query<LayerRow>(`select ${COLUMNS} from ${FROM} where ${SAME} and l.version = $5`, [orgId, ...keyOf(key), version]))[0];
}
