/**
 * Sprout's instructions in layers (VAN-5042 points 14 and 15, VAN-5046).
 * The kernel lives in code (instructions.ts). Above the person sit three
 * kinds of layer kept here, every version of each: the estate's, each
 * persona's, and each domain's, which only an admin changes, and each
 * workspace's, which its owners change. A domain's layer reaches the people
 * who hold the Toolshed pack of its name (ORC-0080 point 7). Every saved version is live at once, and no check runs:
 * the next session that starts reads it. Going back is one more save.
 */
import { isDeepStrictEqual } from 'node:util';
import { BUDGET } from '@vantage/mcp';
import type { Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';
import { estateTold, type OrgCards } from '../cards/org.ts';

/** How long one layer's text may be, whichever layer it is: room for one department's whole rules, since no department borrows another's. The stack's budget (VAN-0027) is what holds a person's layers together. */
export const LAYER_MAX = 16_000;

/** Why a layer of `size` characters is refused, or nothing when it fits. */
export function overLayer(size: number, whose = 'a layer holds'): string | undefined {
  if (size <= LAYER_MAX) return undefined;
  return `${whose} at most ${LAYER_MAX} characters; this one has ${size}, so cut ${size - LAYER_MAX}. Every layer a person reads counts toward one stack of at most ${BUDGET.standing.stack} (VAN-0027): what this one takes, the person's own instructions lose`;
}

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
  /** What the organization answered on its cards; only its own layer has any. */
  readonly cards: OrgCards;
  /** What Sprout goes by under this version of a persona; empty is Sprout, as every other layer's is. */
  readonly called: string;
  readonly author_id: string | null;
  readonly author: string | null;
  readonly state: LayerState;
  readonly created_at: Date;
  readonly settled_at: Date | null;
}

const COLUMNS = "l.id, l.org_id, l.workspace_id, l.persona, l.domain, l.version, l.text, l.cards, l.called, l.author_id, coalesce(u.email, u.display_name, u.subject) as author, l.state, l.created_at, l.settled_at";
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

/** The organization's own instructions at one version: its cards, the words beside them, and both as every session reads them. */
export interface EstateLayer {
  readonly version: number;
  readonly text: string;
  readonly cards: OrgCards;
  readonly told: string;
}

/** The live version of the organization's own instructions, or the one asked for. */
export async function estateLayer(db: Db, orgId: string, version?: number): Promise<EstateLayer> {
  const row = (await db.query<{ version: number; text: string; cards: OrgCards }>(`select l.version, l.text, l.cards from sprout_layers l where ${SAME} and ${version === undefined ? "l.state = 'live'" : 'l.version = $5'}`, [orgId, ...keyOf(ESTATE), ...(version === undefined ? [] : [version])]))[0];
  return row ? { ...row, told: estateTold(row.cards, row.text) } : { version: 0, text: '', cards: {}, told: '' };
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

/** The live text of each workspace named that has one, and its version, in one read however many are named. */
export async function liveLayers(db: Db, orgId: string, workspaceIds: readonly string[]): Promise<{ id: string; slug: string; name: string; version: number; text: string }[]> {
  const rows = await db.query<{ workspace_id: string; slug: string | null; name: string | null; version: number; text: string }>(
    `select l.workspace_id, w.slug, w.name, l.version, l.text from sprout_layers l left join workspaces w on w.id = l.workspace_id
      where l.org_id = $1 and l.state = 'live' and l.text <> '' and l.workspace_id = any($2::text[]) order by w.slug`,
    [orgId, [...workspaceIds]],
  );
  return rows.map((r) => ({ id: r.workspace_id, slug: r.slug ?? '', name: r.name ?? '', version: r.version, text: r.text }));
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

/**
 * Saves a new version of a layer, live at once unless `o.live` is false:
 * then it is kept beside the live one, for the pilot to try. Saving what is
 * live again changes nothing. `o.cards` is the organization's answers;
 * none named keeps the live ones. `o.called` is the name a persona gives
 * Sprout; absent keeps the live one's.
 */
export async function saveLayer(db: Db, orgId: string, key: LayerKey, text: string | undefined, authorId: string | null, o: { readonly cards?: OrgCards; readonly called?: string | undefined; readonly live?: boolean } = {}): Promise<Saved> {
  return db.transaction(async (tx) => {
    // One writer of a layer at a time, so two saves never take the same version.
    await tx.query('select pg_advisory_xact_lock(hashtext($1))', [`sprout-layer:${orgId}:${key.workspaceId ?? ''}:${key.persona ?? ''}:${key.domain ?? ''}`]);
    const rows = await tx.query<{ version: number; text: string; cards: OrgCards; called: string; state: LayerState }>(`select l.version, l.text, l.cards, l.called, l.state from sprout_layers l where ${SAME} order by l.version desc`, [orgId, ...keyOf(key)]);
    const live = rows.find((r) => r.state === 'live');
    const words = text ?? live?.text ?? '';
    const cards = o.cards ?? live?.cards ?? {};
    const called = o.called ?? live?.called ?? '';
    if ((live?.text ?? '') === words && (live?.called ?? '') === called && isDeepStrictEqual(live?.cards ?? {}, cards)) return { version: live?.version ?? 0, same: true };
    const version = (rows[0]?.version ?? 0) + 1;
    const id = `lyr_${randomId()}`;
    await tx.query("insert into sprout_layers (id, org_id, workspace_id, persona, domain, version, text, author_id, state, cards, called) values ($1, $2, $3, $4, $5, $6, $7, $8, 'past', $9, $10)", [id, orgId, key.workspaceId, key.persona, key.domain, version, words, authorId, JSON.stringify(cards), called]);
    if (o.live !== false) await goLive(tx, orgId, key, id);
    return { version, same: false };
  });
}

/** Puts a version kept beside the live one in use. */
export async function useLayer(db: Db, orgId: string, key: LayerKey, version: number): Promise<void> {
  await db.transaction(async (tx) => {
    const row = await layerVersion(tx, orgId, key, version);
    if (row) await goLive(tx, orgId, key, row.id);
  });
}

/** The text of one version, for going back to it. */
export async function layerVersion(db: Db, orgId: string, key: LayerKey, version: number): Promise<LayerRow | undefined> {
  return (await db.query<LayerRow>(`select ${COLUMNS} from ${FROM} where ${SAME} and l.version = $5`, [orgId, ...keyOf(key), version]))[0];
}
