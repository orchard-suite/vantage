/**
 * Every version of every skill written in the hub (VAN-5042 point 16): the
 * estate's own, and those of the spaces whose owners write them. A new
 * version is saved only when its text changed, and the one before it is
 * kept as past, so a conversation that began with it keeps it until it
 * ends.
 */
import type { Db } from '../../db/db.ts';
import { maybe } from '../../db/db.ts';
import { randomId, sha256 } from '../../crypto.ts';

export type SkillOrigin = 'estate' | 'workspace';

export interface SkillRow {
  readonly id: string;
  readonly origin: SkillOrigin;
  readonly namespace: string;
  readonly workspace_id: string | null;
  readonly name: string;
  readonly version: number;
  readonly digest: string;
  readonly description: string;
  readonly files: Readonly<Record<string, string>>;
  readonly state: 'live' | 'past';
  readonly created_at: Date;
}

/** One skill as its author wrote it. */
export interface SkillVersion {
  readonly origin: SkillOrigin;
  readonly namespace: string;
  readonly workspaceId?: string;
  readonly name: string;
  /** What identifies its files as they are: a hash of their text. */
  readonly digest: string;
  readonly description: string;
  readonly files: Readonly<Record<string, string>>;
  readonly authorId?: string;
}

const COLUMNS = 'id, origin, namespace, workspace_id, name, version, digest, description, files, state, created_at';

/** The digest of files given as text: a hash over each path and its text. */
export async function textDigest(files: Readonly<Record<string, string>>): Promise<string> {
  return sha256(
    Object.keys(files)
      .sort()
      .map((p) => `${p}\n${files[p]}`)
      .join('\n\0'),
  );
}

export async function liveSkill(db: Db, orgId: string, namespace: string, name: string): Promise<SkillRow | undefined> {
  return maybe<SkillRow>(db, `select ${COLUMNS} from sprout_skills where org_id = $1 and namespace = $2 and name = $3 and state = 'live'`, [orgId, namespace, name]);
}

/** Every live skill. */
export async function liveSkills(db: Db, orgId: string): Promise<SkillRow[]> {
  return db.query<SkillRow>(`select ${COLUMNS} from sprout_skills where org_id = $1 and state = 'live' order by namespace, name`, [orgId]);
}

export async function skillsById(db: Db, orgId: string, ids: readonly string[]): Promise<SkillRow[]> {
  return db.query<SkillRow>(`select ${COLUMNS} from sprout_skills where org_id = $1 and id = any($2::text[]) order by namespace, name`, [orgId, ids]);
}

/** Saves a skill as it is now: a new live version when its files changed, nothing when they did not. */
export async function saveSkill(db: Db, orgId: string, s: SkillVersion): Promise<{ readonly row: SkillRow; readonly changed: boolean }> {
  return db.transaction(async (tx) => {
    await tx.query('select pg_advisory_xact_lock(hashtext($1))', [`sprout-skill:${orgId}:${s.namespace}:${s.name}`]);
    const live = await maybe<SkillRow>(tx, `select ${COLUMNS} from sprout_skills where org_id = $1 and namespace = $2 and name = $3 and state = 'live'`, [orgId, s.namespace, s.name]);
    if (live && live.digest === s.digest) return { row: live, changed: false };
    const top = await maybe<{ v: number }>(tx, 'select coalesce(max(version), 0)::int as v from sprout_skills where org_id = $1 and namespace = $2 and name = $3', [orgId, s.namespace, s.name]);
    if (live) await tx.query("update sprout_skills set state = 'past' where id = $1", [live.id]);
    const [row] = await tx.query<SkillRow>(
      `insert into sprout_skills (id, org_id, origin, namespace, workspace_id, name, version, digest, description, files, state, author_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'live', $11) returning ${COLUMNS}`,
      [`skl_${randomId()}`, orgId, s.origin, s.namespace, s.workspaceId ?? null, s.name, (top?.v ?? 0) + 1, s.digest, s.description, JSON.stringify(s.files), s.authorId ?? null],
    );
    return { row: row!, changed: true };
  });
}

/** Ends one skill's live version. */
export async function retireSkill(db: Db, orgId: string, namespace: string, name: string): Promise<boolean> {
  return (await db.query("update sprout_skills set state = 'past' where org_id = $1 and namespace = $2 and name = $3 and state = 'live' returning id", [orgId, namespace, name])).length > 0;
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
