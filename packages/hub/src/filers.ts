/**
 * Who files into a space's request kind (VAN-2027). Filing is a roster of
 * its own, apart from the grants that open a space: a filer files a
 * request, with its title and body, and opens nothing else there, so no
 * reader of grants and no sync of the scope tree ever meets one. Members
 * file too: anyone the space opens to. A subject holds one role in a
 * space, so naming a filer takes away their grant, and granting a member
 * takes away their filer row. The organization's row is the open door,
 * which a space gets with its first request kind.
 */
import type { Lane } from '@vantage/model';
import type { Principal } from './auth/principal.ts';
import { memberTeams } from './auth/identity.ts';
import { scopeReaches } from './auth/principal.ts';
import { randomId } from './crypto.ts';
import { maybe, type Db } from './db/db.ts';
import { forbidden } from './http.ts';
import { once } from './load/loader.ts';
import { LANE_READS, laneSql, writerSql } from './tracking/sql-rules.ts';

export type SubjectKind = 'user' | 'team' | 'org';

/** How a person stands in a space: one of its members, one of its filers, or neither. */
export type AskerStanding = 'member' | 'filer' | 'neither';

/** A space as these checks read it. */
export interface Space {
  readonly id: string;
  readonly org_id: string;
  readonly owner_user_id: string | null;
}

const SUBJECT = `((subject_kind = 'org' and subject_id = $2) or (subject_kind = 'user' and subject_id = $3) or (subject_kind = 'team' and subject_id = any($4::text[])))`;

/** Adds a filer row, leaving any grant the subject holds as it is. */
export async function addFiler(db: Db, orgId: string, workspaceId: string, kind: SubjectKind, subjectId: string): Promise<void> {
  await db.query('insert into filers (id, org_id, workspace_id, subject_kind, subject_id) values ($1, $2, $3, $4, $5) on conflict (workspace_id, subject_kind, subject_id) do nothing', [randomId(), orgId, workspaceId, kind, subjectId]);
}

/** Names a filer, in place of any grant the subject holds there; the space's owner stays its owner. */
export async function setFiler(db: Db, space: Space, kind: SubjectKind, subjectId: string): Promise<void> {
  if (kind === 'user' && subjectId === space.owner_user_id) return;
  await db.query('delete from grants where workspace_id = $1 and subject_kind = $2 and subject_id = $3', [space.id, kind, subjectId]);
  await addFiler(db, space.org_id, space.id, kind, subjectId);
}

/** Takes a subject's filer row away, as a grant to them is set: a member files already. */
export async function dropFiler(db: Db, workspaceId: string, kind: SubjectKind, subjectId: string): Promise<void> {
  await db.query('delete from filers where workspace_id = $1 and subject_kind = $2 and subject_id = $3', [workspaceId, kind, subjectId]);
}

/** Opens a space's door to the organization, as its first request kind is saved. */
export const openDoor = (db: Db, orgId: string, workspaceId: string): Promise<void> => addFiler(db, orgId, workspaceId, 'org', orgId);

/** How a person stands in a space, from its owner, its grants, and its filers. */
export async function standingIn(db: Db, space: Space, userId: string, teamIds?: readonly string[]): Promise<AskerStanding> {
  if (space.owner_user_id === userId) return 'member';
  const params = [space.id, space.org_id, userId, [...(teamIds ?? (await memberTeams(db, userId, space.org_id)))]];
  if (await maybe(db, `select 1 as x from grants where workspace_id = $1 and ${SUBJECT} limit 1`, params)) return 'member';
  return (await maybe(db, `select 1 as x from filers where workspace_id = $1 and ${SUBJECT} limit 1`, params)) ? 'filer' : 'neither';
}

/** How a request's asker stands in the space that holds it, read now (VAN-2027). */
export async function askerStanding(db: Db, workspaceId: string, userId: string): Promise<AskerStanding> {
  // Asked once a request for each space and asker, so a page of cards with the same asker reads it once.
  return once(`asker-standing\n${workspaceId}\n${userId}`, ['workspaces', 'grants', 'filers', 'team_members'], async () => {
    const space = await maybe<Space>(db, 'select id, org_id, owner_user_id from workspaces where id = $1', [workspaceId]);
    return space ? standingIn(db, space, userId) : 'neither';
  });
}

/** The lane a person enters in a space (VAN-3155 point 1): the first of its lanes that holds them, else its last, read now. The card, the gate, and the answer a product gets all read this one rule. */
export async function laneOf(db: Db, workspaceId: string, userId: string): Promise<Lane | undefined> {
  return once(`lane\n${workspaceId}\n${userId}`, LANE_READS, async () => (await maybe<{ lane: Lane | null }>(db, `select ${laneSql('$1::text', '$2::text')} as lane`, [workspaceId, userId]))?.lane ?? undefined);
}

/** Whether a person's own filing takes work on in a space (VAN-3214): they write the space, and their lane is not weighed first. */
export async function takesOn(db: Db, workspaceId: string, userId: string): Promise<boolean> {
  if ((await laneOf(db, workspaceId, userId))?.gate.weigh !== false) return false;
  return (await maybe(db, `select 1 as x where ${writerSql('$1::text', '$2::text')}`, [workspaceId, userId])) !== undefined;
}

/** Where to ask for a way in: the space's owner, or its authors when it has none. */
async function whomToAsk(db: Db, space: Space & { readonly name: string }): Promise<string> {
  const owner = space.owner_user_id ? await maybe<{ email: string | null }>(db, 'select email from users where id = $1', [space.owner_user_id]) : undefined;
  return owner?.email ? `its owner, ${owner.email},` : 'one of its authors';
}

/**
 * A request is a space's front door (VAN-3029): throws 403 unless the
 * caller, or for an app the asker it names, may file into the space, as
 * one of its members or its filers. A caller the space opens to is let in
 * before this. An automation token files only where its scope reaches,
 * and a Platform admin files anywhere.
 */
export async function requireFiles(db: Db, p: Principal, workspaceId: string, o: { readonly asker?: string } = {}): Promise<void> {
  const space = await maybe<Space & { readonly name: string }>(db, 'select id, org_id, owner_user_id, name from workspaces where id = $1', [workspaceId]);
  if (!space) throw forbidden('that space is gone');
  if (p.token?.kind === 'automation' && !p.module && !scopeReaches(p.token.scope, space.id)) throw forbidden(`this token's scope does not reach ${space.name}, so it files no request there`);
  const userId = o.asker ?? p.userId;
  const teams = o.asker ? undefined : p.teamIds;
  if ((await standingIn(db, space, userId, teams)) !== 'neither') return;
  if (await maybe(db, "select 1 as x from users where id = $1 and system_role = 'platform'", [userId])) return;
  const who = o.asker ? 'the person this request is for' : 'you';
  throw forbidden(`${who} may not file requests into ${space.name}: only its members and the filers it names do (VAN-2027); ask ${await whomToAsk(db, space)} to add ${o.asker ? 'them' : 'you'} as a filer, or a member to file it`);
}
