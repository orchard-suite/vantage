/**
 * Where voices are kept (VAN-5097): a person's, a team space's, or the
 * organization's, every version of each. The newest version is the one in
 * force. A person changes their own; a space's owner, or an admin, changes
 * its team's; an admin changes the organization's. Only a person signed in
 * changes one: what an agent would change waits as a suggestion
 * (suggestions.ts).
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { audit } from '../audit.ts';
import { isWorkspaceOwner, type AccessibleWorkspace } from '../authz.ts';
import { signedInPerson } from '../cards/cards.ts';
import { randomId } from '../crypto.ts';
import type { Db } from '../db/db.ts';
import { maybe } from '../db/db.ts';
import { badRequest, conflict, forbidden, notFound } from '../http.ts';
import { can } from '../roles.ts';
import { workspaceAt } from '../text/workspace-at.ts';
import { PersonVoiceSchema, TeamVoiceSchema } from './schema.ts';
import { PERSON_START, TEAM_START, type PersonVoice, type TeamVoice, type Voice } from './model.ts';

/** Whose voice it is. */
export type Owner =
  | { readonly kind: 'person'; readonly userId: string }
  | { readonly kind: 'space'; readonly ws: Pick<AccessibleWorkspace, 'id' | 'slug' | 'name' | 'owner_user_id'> }
  | { readonly kind: 'org' };

export type VoiceVia = 'save' | 'import' | 'restore' | 'suggestion' | 'draft';

export interface Live<V extends Voice = Voice> {
  /** 0 while nobody has saved one: the voice every owner starts from. */
  readonly version: number;
  readonly voice: V;
  readonly at?: string;
}

export interface VoiceVersion {
  readonly version: number;
  readonly via: VoiceVia;
  readonly at: string;
}

/** The columns that name an owner, as a query compares them. */
export const keyOf = (o: Owner): readonly [user: string | null, workspace: string | null] => [o.kind === 'person' ? o.userId : null, o.kind === 'space' ? o.ws.id : null];
export const OWNED = "org_id = $1 and coalesce(user_id, '') = coalesce($2, '') and coalesce(workspace_id, '') = coalesce($3, '')";

/** A voice's body as its owner's kind reads it; one that no longer reads starts again. */
function read(o: Owner, body: unknown): Voice {
  const r = (o.kind === 'person' ? PersonVoiceSchema : TeamVoiceSchema).safeParse(body);
  return r.success ? (r.data as Voice) : o.kind === 'person' ? PERSON_START : TEAM_START;
}

async function newest(db: Db, orgId: string, o: Owner): Promise<Live> {
  const row = await maybe<{ version: number; body: unknown; created_at: Date }>(db, `select version, body, created_at from voices where ${OWNED} order by version desc limit 1`, [orgId, ...keyOf(o)]);
  return row ? { version: row.version, voice: read(o, row.body), at: row.created_at.toISOString() } : { version: 0, voice: o.kind === 'person' ? PERSON_START : TEAM_START };
}

export const personVoice = async (db: Db, orgId: string, userId: string): Promise<Live<PersonVoice>> => (await newest(db, orgId, { kind: 'person', userId })) as Live<PersonVoice>;
export const teamVoice = async (db: Db, orgId: string, o: Exclude<Owner, { kind: 'person' }>): Promise<Live<TeamVoice>> => (await newest(db, orgId, o)) as Live<TeamVoice>;
export const liveVoice = newest;

/** The spaces of some whose team keeps a voice of its own. */
export async function spacesWithVoice(db: Db, orgId: string, ids: readonly string[]): Promise<Set<string>> {
  if (!ids.length) return new Set();
  const rows = await db.query<{ workspace_id: string }>('select distinct workspace_id from voices where org_id = $1 and workspace_id = any($2::text[])', [orgId, [...ids]]);
  return new Set(rows.map((r) => r.workspace_id));
}

/** Whether the caller, signed in, changes this voice. */
export function mayChange(p: Principal, o: Owner): boolean {
  if (p.viewAs || !signedInPerson(p)) return false;
  return o.kind === 'person' ? o.userId === p.userId : o.kind === 'space' ? isWorkspaceOwner(p, o.ws) : can(p, 'hub', 'act');
}

export function requireChange(p: Principal, o: Owner): void {
  if (mayChange(p, o)) return;
  if (!signedInPerson(p)) throw forbidden('only a person, signed in, changes a writing voice; write it to its address and it waits for them as a suggestion');
  throw forbidden(o.kind === 'person' ? 'only you change your own voice' : o.kind === 'space' ? `only ${o.ws.name}'s owner or an admin changes its publishing voice` : "only an admin changes the organization's publishing voice");
}

/** The owner a page or an address names: @me, the organization with no name, or a team space the caller reads. */
export async function ownerAt(ctx: AppContext, p: Principal, name: string | undefined): Promise<Owner> {
  if (!name) return { kind: 'org' };
  if (name === '@me') return { kind: 'person', userId: p.userId };
  const ws = await workspaceAt(ctx, p, name, 'viewer');
  if (ws.kind === 'personal') throw badRequest(`${name} is a personal space: what goes out from it is in its person's own voice, at voice/@me`);
  return { kind: 'space', ws };
}

/** Checks a whole voice an owner sends. */
export function checkedVoice(o: Owner, input: unknown): Voice {
  const r = (o.kind === 'person' ? PersonVoiceSchema : TeamVoiceSchema).safeParse(input);
  if (!r.success) throw badRequest(`the voice does not read: ${r.error.issues.map((i) => `${i.path.join('.') || 'voice'}: ${i.message}`).join('; ')}`);
  const v = r.data as Voice;
  if ('groups' in v && !v.groups.some((g) => g.id === v.titles.group)) throw badRequest('the title rule names a group that is there');
  return v;
}

/** Adds a version inside a transaction, when the voice still stands at `base`; the same words again add none. */
export async function addVersion(tx: Db, orgId: string, o: Owner, voice: Voice, by: string, via: VoiceVia, base?: number): Promise<Live> {
  await tx.query('select pg_advisory_xact_lock(hashtext($1))', [`voice:${orgId}:${keyOf(o).join(':')}`]);
  const now = await newest(tx, orgId, o);
  if (base !== undefined && base !== now.version) throw conflict(`this voice moved to version ${now.version} while you worked from ${base}; open it again and make the change there`);
  if (now.version > 0 && JSON.stringify(now.voice) === JSON.stringify(voice)) return now;
  const row = await maybe<{ created_at: Date }>(tx, 'insert into voices (id, org_id, user_id, workspace_id, version, body, via, author) values ($1, $2, $3, $4, $5, $6::jsonb, $7, $8) returning created_at', [`voc_${randomId()}`, orgId, ...keyOf(o), now.version + 1, JSON.stringify(voice), via, by]);
  return { version: now.version + 1, voice, at: row!.created_at.toISOString() };
}

const target = (o: Owner): string => (o.kind === 'person' ? `user:${o.userId}` : o.kind === 'space' ? `workspace:${o.ws.id}` : 'organization');

/** Saves a whole voice its owner changed, from the version they opened. */
export async function saveVoice(ctx: AppContext, p: Principal, o: Owner, input: unknown, base: number, via: VoiceVia = 'save'): Promise<Live> {
  requireChange(p, o);
  const voice = checkedVoice(o, input);
  const live = await ctx.db.transaction((tx) => addVersion(tx, p.orgId, o, voice, p.userId, via, base));
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'voice.save', surface: p.surface, target: target(o), details: { version: live.version, via } });
  return live;
}

/** Changes the voice from whatever it says now: placing a person, for one. */
export async function changeVoice(ctx: AppContext, p: Principal, o: Owner, change: (v: Voice) => Voice, via: VoiceVia = 'save'): Promise<Live> {
  requireChange(p, o);
  const now = await newest(ctx.db, p.orgId, o);
  return saveVoice(ctx, p, o, change(now.voice), now.version, via);
}

export async function voiceVersions(db: Db, orgId: string, o: Owner, limit = 50): Promise<VoiceVersion[]> {
  const rows = await db.query<{ version: number; via: VoiceVia; created_at: Date }>(`select version, via, created_at from voices where ${OWNED} order by version desc limit $4`, [orgId, ...keyOf(o), limit]);
  return rows.map((r) => ({ version: r.version, via: r.via, at: r.created_at.toISOString() }));
}

export async function voiceVersion(db: Db, orgId: string, o: Owner, version: number): Promise<Voice> {
  const row = await maybe<{ body: unknown }>(db, `select body from voices where ${OWNED} and version = $4`, [orgId, ...keyOf(o), version]);
  if (!row) throw notFound(`version ${version} of this voice`);
  return read(o, row.body);
}
