/**
 * Sprout's instructions in layers (VAN-5042 points 14 and 15). The kernel
 * lives in code (instructions.ts). Above the person sit two layers kept
 * here, every version of each: the estate's, which only an admin changes,
 * and each workspace's, which its owners change. A new estate version waits
 * in `checking` until Sprout's evals pass on it (layer-check.ts); a text that
 * was live before goes live at once, so going back is one act. A
 * workspace's version is live as it is saved.
 */
import type { Db } from '../db/db.ts';
import { randomId } from '../crypto.ts';

/** How long one layer's text may be. */
export const LAYER_MAX = 8000;
/** Where a new estate version is announced to the copies that check it. */
export const SPROUT_LAYER_CHANNEL = 'vantage_sprout_layer';

export type LayerState = 'checking' | 'live' | 'failed' | 'past';

/** One case's result in a check. */
export interface CaseVerdict {
  readonly name: string;
  readonly score?: number;
  readonly failed?: readonly string[];
  readonly fault?: string;
}

/** What a check said. */
export interface LayerVerdict {
  readonly pass: boolean;
  readonly bar?: number;
  readonly cases?: readonly CaseVerdict[];
  /** Why the version never ran its check, or why the check could not judge it. */
  readonly note?: string;
}

export interface LayerRow {
  readonly id: string;
  readonly org_id: string;
  readonly workspace_id: string | null;
  readonly version: number;
  readonly text: string;
  readonly author_id: string | null;
  readonly author: string | null;
  readonly state: LayerState;
  readonly verdict: LayerVerdict | null;
  readonly created_at: Date;
  readonly settled_at: Date | null;
}

const COLUMNS = "l.id, l.org_id, l.workspace_id, l.version, l.text, l.author_id, coalesce(u.email, u.display_name, u.subject) as author, l.state, l.verdict, l.created_at, l.settled_at";
const FROM = 'sprout_layers l left join users u on u.id = l.author_id';
const SAME = 'l.org_id = $1 and l.workspace_id is not distinct from $2';

/** Every version of one layer, newest first. */
export async function layerVersions(db: Db, orgId: string, workspaceId: string | null, limit = 50): Promise<LayerRow[]> {
  return db.query<LayerRow>(`select ${COLUMNS} from ${FROM} where ${SAME} order by l.version desc limit $3`, [orgId, workspaceId, limit]);
}

/** The live text of the estate's layer and of each workspace named that has one. */
export async function liveLayers(db: Db, orgId: string, workspaceIds: readonly string[]): Promise<{ estate: string; workspaces: { id: string; slug: string; name: string; text: string }[] }> {
  const rows = await db.query<{ workspace_id: string | null; slug: string | null; name: string | null; text: string }>(
    `select l.workspace_id, w.slug, w.name, l.text from sprout_layers l left join workspaces w on w.id = l.workspace_id
      where l.org_id = $1 and l.state = 'live' and l.text <> '' and (l.workspace_id is null or l.workspace_id = any($2::text[])) order by w.slug nulls first`,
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
  readonly state: LayerState;
  /** Nothing changed: the text is the live one. */
  readonly same: boolean;
}

/** Makes `id` the layer's live version, and its live one before it past. */
async function goLive(tx: Db, orgId: string, workspaceId: string | null, id: string): Promise<void> {
  await tx.query(`update sprout_layers l set state = 'past' where ${SAME} and l.state = 'live' and l.id <> $3`, [orgId, workspaceId, id]);
  await tx.query("update sprout_layers set state = 'live', settled_at = coalesce(settled_at, now()), checker = null, checker_until = null where id = $1", [id]);
}

/**
 * Saves a new version of a layer. The workspace's goes live now; the
 * estate's goes live now only when the text was live before, and waits for
 * its check otherwise. A version still checking that this one replaces
 * never goes live.
 */
export async function saveLayer(db: Db, orgId: string, workspaceId: string | null, text: string, authorId: string | null, o: { readonly checked?: boolean } = {}): Promise<Saved> {
  return db.transaction(async (tx) => {
    // One writer of a layer at a time, so two saves never take the same version.
    await tx.query('select pg_advisory_xact_lock(hashtext($1))', [`sprout-layer:${orgId}:${workspaceId ?? ''}`]);
    const rows = await tx.query<{ id: string; version: number; text: string; state: LayerState }>(`select l.id, l.version, l.text, l.state from sprout_layers l where ${SAME} order by l.version desc`, [orgId, workspaceId]);
    const live = rows.find((r) => r.state === 'live');
    // The writer's last word replaces a version still waiting for its check, even when it is the live text again.
    await tx.query(`update sprout_layers l set state = 'failed', settled_at = now(), checker = null, checker_until = null, verdict = $3::jsonb where ${SAME} and l.state = 'checking'`, [orgId, workspaceId, JSON.stringify({ pass: false, note: 'a newer version replaced it before its check ended' } satisfies LayerVerdict)]);
    if ((live?.text ?? '') === text) return { version: live?.version ?? 0, state: 'live', same: true };
    const version = (rows[0]?.version ?? 0) + 1;
    const id = `lyr_${randomId()}`;
    // The kernel alone, or a text that passed before, needs no check.
    const known = text === '' || rows.some((r) => r.text === text && (r.state === 'live' || r.state === 'past'));
    // A hub in memory that runs Sprout's own evals takes its estate layer as checked.
    const state: LayerState = workspaceId !== null || known || o.checked ? 'live' : 'checking';
    await tx.query('insert into sprout_layers (id, org_id, workspace_id, version, text, author_id, state) values ($1, $2, $3, $4, $5, $6, $7)', [id, orgId, workspaceId, version, text, authorId, 'checking']);
    if (state === 'live') await goLive(tx, orgId, workspaceId, id);
    else await tx.notify(SPROUT_LAYER_CHANNEL, id);
    return { version, state, same: false };
  });
}

/** The text of one version, for going back to it. */
export async function layerVersion(db: Db, orgId: string, workspaceId: string | null, version: number): Promise<LayerRow | undefined> {
  return (await db.query<LayerRow>(`select ${COLUMNS} from ${FROM} where ${SAME} and l.version = $3`, [orgId, workspaceId, version]))[0];
}

/** Takes the oldest estate version that waits for its check, for `ms`, unless another copy holds it. */
export async function claimCheck(db: Db, checker: string, ms: number): Promise<LayerRow | undefined> {
  const rows = await db.query<{ id: string }>(
    `update sprout_layers set checker = $1, checker_until = now() + ($2 || ' milliseconds')::interval
      where id = (select id from sprout_layers where state = 'checking' and (checker_until is null or checker_until < now()) order by created_at limit 1 for update skip locked)
      returning id`,
    [checker, String(ms)],
  );
  const id = rows[0]?.id;
  return id ? (await db.query<LayerRow>(`select ${COLUMNS} from ${FROM} where l.id = $1`, [id]))[0] : undefined;
}

/** Keeps a check this copy holds for another `ms`; false when it lost it, or the version was replaced. */
export async function renewCheck(db: Db, id: string, checker: string, ms: number): Promise<boolean> {
  const rows = await db.query<{ id: string }>("update sprout_layers set checker_until = now() + ($3 || ' milliseconds')::interval where id = $1 and checker = $2 and state = 'checking' returning id", [id, checker, String(ms)]);
  return rows.length > 0;
}

/** Ends a check: live on a pass, failed otherwise. A version replaced while it ran stays as the replacement left it. */
export async function settleCheck(db: Db, id: string, checker: string, verdict: LayerVerdict): Promise<LayerState | undefined> {
  return db.transaction(async (tx) => {
    const row = (await tx.query<{ org_id: string; workspace_id: string | null; state: LayerState }>("select org_id, workspace_id, state from sprout_layers where id = $1 and checker = $2 for update", [id, checker]))[0];
    if (!row || row.state !== 'checking') return undefined;
    await tx.query('update sprout_layers set verdict = $2::jsonb, settled_at = now(), checker = null, checker_until = null where id = $1', [id, JSON.stringify(verdict)]);
    if (verdict.pass) await goLive(tx, row.org_id, row.workspace_id, id);
    else await tx.query("update sprout_layers set state = 'failed' where id = $1", [id]);
    return verdict.pass ? 'live' : 'failed';
  });
}
