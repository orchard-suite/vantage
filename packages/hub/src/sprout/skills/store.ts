/**
 * Every version of every skill and command Sprout may load (VAN-5042
 * point 16), from the estate's marketplace, the estate's own, and the
 * workspaces whose owners write them. A new version is saved only when its
 * files changed, and the one before it is kept as past, so a conversation
 * that began with it keeps it until it ends.
 */
import type { Db } from '../../db/db.ts';
import { maybe } from '../../db/db.ts';
import { randomId, sha256 } from '../../crypto.ts';

export type SkillOrigin = 'marketplace' | 'estate' | 'workspace';
export type SkillKind = 'skill' | 'command';

export interface SkillRow {
  readonly id: string;
  readonly origin: SkillOrigin;
  readonly namespace: string;
  readonly workspace_id: string | null;
  readonly kind: SkillKind;
  readonly name: string;
  readonly version: number;
  readonly digest: string;
  readonly description: string;
  readonly files: Readonly<Record<string, string>>;
  readonly scripts: readonly string[];
  readonly refused: string | null;
  readonly state: 'live' | 'past';
  readonly created_at: Date;
}

/** One skill as a source has it now. */
export interface SkillVersion {
  readonly origin: SkillOrigin;
  readonly namespace: string;
  readonly workspaceId?: string;
  readonly kind: SkillKind;
  readonly name: string;
  /** What identifies its files as they are: a hash of their hashes, or of their text. */
  readonly digest: string;
  readonly description: string;
  readonly files: Readonly<Record<string, string>>;
  readonly scripts: readonly string[];
  readonly refused?: string;
  readonly authorId?: string;
}

const COLUMNS = 'id, origin, namespace, workspace_id, kind, name, version, digest, description, files, scripts, refused, state, created_at';

/** The digest of files given as text: a hash over each path and its text. */
export async function textDigest(files: Readonly<Record<string, string>>): Promise<string> {
  return sha256(
    Object.keys(files)
      .sort()
      .map((p) => `${p}\n${files[p]}`)
      .join('\n\0'),
  );
}

export async function liveSkill(db: Db, orgId: string, namespace: string, kind: SkillKind, name: string): Promise<SkillRow | undefined> {
  return maybe<SkillRow>(db, `select ${COLUMNS} from sprout_skills where org_id = $1 and namespace = $2 and kind = $3 and name = $4 and state = 'live'`, [orgId, namespace, kind, name]);
}

/** Every live skill of an origin, or of every origin. */
export async function liveSkills(db: Db, orgId: string, origin?: SkillOrigin): Promise<SkillRow[]> {
  return db.query<SkillRow>(`select ${COLUMNS} from sprout_skills where org_id = $1 and state = 'live'${origin ? ' and origin = $2' : ''} order by namespace, kind, name`, origin ? [orgId, origin] : [orgId]);
}

export async function skillsById(db: Db, orgId: string, ids: readonly string[]): Promise<SkillRow[]> {
  return db.query<SkillRow>(`select ${COLUMNS} from sprout_skills where org_id = $1 and id = any($2::text[]) order by namespace, kind, name`, [orgId, ids]);
}

/** Saves a skill as it is now: a new live version when its files changed, nothing when they did not. */
export async function saveSkill(db: Db, orgId: string, s: SkillVersion): Promise<{ readonly row: SkillRow; readonly changed: boolean }> {
  return db.transaction(async (tx) => {
    await tx.query('select pg_advisory_xact_lock(hashtext($1))', [`sprout-skill:${orgId}:${s.namespace}:${s.kind}:${s.name}`]);
    const live = await maybe<SkillRow>(tx, `select ${COLUMNS} from sprout_skills where org_id = $1 and namespace = $2 and kind = $3 and name = $4 and state = 'live'`, [orgId, s.namespace, s.kind, s.name]);
    if (live && live.digest === s.digest && (live.refused ?? undefined) === s.refused) return { row: live, changed: false };
    const top = await maybe<{ v: number }>(tx, 'select coalesce(max(version), 0)::int as v from sprout_skills where org_id = $1 and namespace = $2 and kind = $3 and name = $4', [orgId, s.namespace, s.kind, s.name]);
    if (live) await tx.query("update sprout_skills set state = 'past' where id = $1", [live.id]);
    const [row] = await tx.query<SkillRow>(
      `insert into sprout_skills (id, org_id, origin, namespace, workspace_id, kind, name, version, digest, description, files, scripts, refused, state, author_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'live', $14) returning ${COLUMNS}`,
      [`skl_${randomId()}`, orgId, s.origin, s.namespace, s.workspaceId ?? null, s.kind, s.name, (top?.v ?? 0) + 1, s.digest, s.description, JSON.stringify(s.files), [...s.scripts], s.refused ?? null, s.authorId ?? null],
    );
    return { row: row!, changed: true };
  });
}

/** Ends the live version of every skill of an origin's namespaces that `keep` does not name: it left its source. */
export async function retireSkills(db: Db, orgId: string, origin: SkillOrigin, keep: readonly string[]): Promise<number> {
  const gone = await db.query<{ id: string }>("update sprout_skills set state = 'past' where org_id = $1 and origin = $2 and state = 'live' and not (id = any($3::text[])) returning id", [orgId, origin, keep]);
  return gone.length;
}

/** Ends one skill's live version. */
export async function retireSkill(db: Db, orgId: string, namespace: string, kind: SkillKind, name: string): Promise<boolean> {
  return (await db.query("update sprout_skills set state = 'past' where org_id = $1 and namespace = $2 and kind = $3 and name = $4 and state = 'live' returning id", [orgId, namespace, kind, name])).length > 0;
}

/** Keeps that a turn used a skill, by the name Sprout called it. */
export async function keepSkillUse(db: Db, use: { orgId: string; conversationId: string; userId: string; namespace: string; name: string; skillId?: string }): Promise<void> {
  await db.query('insert into sprout_skill_uses (id, org_id, skill_id, namespace, name, conversation_id, user_id) values ($1, $2, $3, $4, $5, $6, $7)', [`sku_${randomId()}`, use.orgId, use.skillId ?? null, use.namespace, use.name, use.conversationId, use.userId]);
}

/** How often each skill was used since a day, by its name as Sprout calls it. */
export async function skillUses(db: Db, orgId: string, since: Date): Promise<Map<string, number>> {
  const rows = await db.query<{ key: string; n: number }>("select namespace || ':' || name as key, count(*)::int as n from sprout_skill_uses where org_id = $1 and created_at >= $2 group by namespace, name", [orgId, since]);
  return new Map(rows.map((r) => [r.key, r.n]));
}
