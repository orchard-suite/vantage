/**
 * The skills written in the hub, as text (VAN-5002, VAN-5042 point 16):
 *
 * - `skills`: the catalog. Every skill written here, by the name Sprout
 *   calls it, with where it came from, its version, and how often it was
 *   used in the last 30 days. What a person's packs hold is not in it: the
 *   hub keeps no copy of the plugin store (ORC-0080 point 3).
 * - `skills/estate/<name>`: the estate's own, which an admin writes and may
 *   name at `sprout` to fill the chief of staff slot. No conversation loads
 *   one as a skill.
 * - `skills/<space>/<name>`: a space's own, which its owner or an admin
 *   writes once an admin turns its skills on at `sprout`.
 *
 * A written skill is live as it is saved; a conversation already open
 * keeps the version it began with. An empty text retires it. A skill that
 * asks for a tool or a power is refused with the reason.
 */
import { stringify } from 'yaml';
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { isWorkspaceOwner, memberWorkspaces } from '../../authz.ts';
import { audit } from '../../audit.ts';
import { sha256 } from '../../crypto.ts';
import { badRequest, forbidden, HttpError } from '../../http.ts';
import { workspaceAt } from '../../text/workspace-at.ts';
import type { ChangeResult } from '../../text/change.ts';
import { SPROUT, sproutSettings } from '../settings.ts';
import { skillHead, SKILL_MAX_CHARS } from './check.ts';
import { calledName, ESTATE, spacePlugin } from './names.ts';
import { liveSkill, liveSkills, retireSkill, saveSkill, skillUses, textDigest, type SkillRow } from './store.ts';
import { can } from '../../roles.ts';

/** The address of the catalog; a skill is under it. */
export const SKILLS = 'skills';
const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;
const DAY_MS = 86_400_000;

/** The skills a person may see: the estate's, and those of the spaces they belong to; an admin sees all. */
async function visible(ctx: AppContext, p: Principal): Promise<SkillRow[]> {
  const rows = await liveSkills(ctx.db, p.orgId);
  if (can(p, 'sprout', 'read')) return rows;
  const mine = new Set((await memberWorkspaces(ctx.db, p)).map((w) => w.id));
  return rows.filter((r) => r.workspace_id === null || mine.has(r.workspace_id));
}

async function catalogThing(ctx: AppContext, p: Principal): Promise<{ address: string; version: string; text: string }> {
  const [rows, uses] = await Promise.all([visible(ctx, p), skillUses(ctx.db, p.orgId, new Date(Date.now() - 30 * DAY_MS))]);
  const entry = (r: SkillRow): Record<string, unknown> => ({
    name: calledName(r),
    from: r.origin === 'workspace' ? `space ${r.namespace}` : 'the estate, for the chief of staff slot',
    version: r.version,
    ...(r.origin === 'workspace' ? { 'uses, 30 days': uses.get(calledName(r)) ?? 0 } : {}),
    ...(r.description ? { description: r.description } : {}),
  });
  const body = rows.length ? stringify({ skills: rows.map(entry) }, { lineWidth: 0 }) : 'skills: []\n';
  const text = `# The skills written in this hub. Read one at ${SKILLS}/<space>/<name>, or ${SKILLS}/${ESTATE}/<name>. Which spaces write them is set at ${SPROUT}. Every other skill comes from a person's tool packs and is not listed here.\n${body}`;
  return { address: SKILLS, version: (await sha256(text)).slice(0, 16), text };
}

/** A skill's place: whose it is, and whether the caller may change it. */
async function placeOf(ctx: AppContext, p: Principal, namespace: string, write: boolean): Promise<{ origin: 'estate' | 'workspace'; workspaceId?: string }> {
  if (namespace === ESTATE) {
    if (write && !can(p, 'sprout', 'act')) throw forbidden("only an admin writes the estate's own skills");
    return { origin: 'estate' };
  }
  const ws = await workspaceAt(ctx, p, namespace, write ? 'author' : 'viewer');
  if (!write) return { origin: 'workspace', workspaceId: ws.id };
  if (!(await sproutSettings(ctx.db, p.orgId)).workspaces.has(ws.id)) throw forbidden(`${ws.slug} does not write skills; an admin turns them on under skills.workspaces at ${SPROUT}`);
  if (!isWorkspaceOwner(p, ws)) throw forbidden(`only ${ws.slug}'s owner or an admin writes its skills`);
  return { origin: 'workspace', workspaceId: ws.id };
}

function split(path: string): { namespace: string; name: string } {
  const [namespace, name, ...more] = path.split('/');
  if (!namespace || !name || more.length || !NAME.test(name)) throw badRequest(`${SKILLS}/${path} is not a skill's address; it is ${SKILLS}/<space>/<name> or ${SKILLS}/${ESTATE}/<name>, the name lower case letters, digits, and hyphens`);
  return { namespace, name };
}

async function skillThing(ctx: AppContext, p: Principal, path: string): Promise<{ address: string; version: string; text: string }> {
  const { namespace, name } = split(path);
  const place = await placeOf(ctx, p, namespace, false);
  const row = await liveSkill(ctx.db, p.orgId, namespace, name);
  if (!row || (place.workspaceId && row.workspace_id !== place.workspaceId)) throw new HttpError(404, `${SKILLS}/${path} is not a skill; read ${SKILLS} for the catalog`);
  return { address: `${SKILLS}/${path}`, version: String(row.version), text: row.files['SKILL.md'] ?? '' };
}

export async function skillsThing(ctx: AppContext, p: Principal, path: string | undefined): Promise<{ address: string; version: string; text: string }> {
  return path ? skillThing(ctx, p, path) : catalogThing(ctx, p);
}

/** Saves a skill the estate or a workspace writes, or retires it with an empty text. */
export async function writeSkill(ctx: AppContext, p: Principal, path: string | undefined, text: string): Promise<ChangeResult> {
  if (!path) throw badRequest(`${SKILLS} is the catalog and reads only; write one skill at ${SKILLS}/<space>/<name>`);
  const { namespace, name } = split(path);
  const place = await placeOf(ctx, p, namespace, true);
  const address = `${SKILLS}/${path}`;
  const body = text.trim();
  if (!body) {
    const gone = await retireSkill(ctx.db, p.orgId, namespace, name);
    if (gone) await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'sprout.skill.retire', surface: p.surface, target: address });
    return { address, status: gone ? 'saved' : 'unchanged', version: '', message: gone ? `retired ${address}; a conversation that starts from now on does not load it` : `${address} is not a skill` };
  }
  if (body.length > SKILL_MAX_CHARS) throw badRequest(`a skill holds at most ${SKILL_MAX_CHARS} characters; this one has ${body.length}`);
  const head = skillHead(body);
  if (head.refused) throw badRequest(`${address} is refused: ${head.refused}. Sprout's tools are its grant, and a skill only guides how it uses them`);
  if (!head.description) throw badRequest(`${address} needs a description in its header, which is how Sprout knows when to use it:\n---\nname: ${name}\ndescription: When to use it, in a sentence.\n---`);
  const files = { 'SKILL.md': `${body}\n` };
  const { row, changed } = await saveSkill(ctx.db, p.orgId, { origin: place.origin, namespace, ...(place.workspaceId ? { workspaceId: place.workspaceId } : {}), name, digest: await textDigest(files), description: head.description, files, authorId: p.userId });
  if (!changed) return { address, status: 'unchanged', version: String(row.version), message: `${address} already says that; version ${row.version} is live` };
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'sprout.skill.save', surface: p.surface, target: address, details: { before: row.version > 1 ? row.version - 1 : null, version: row.version } });
  return { address, status: 'saved', version: String(row.version), message: `saved ${address} as version ${row.version}; ${place.origin === 'workspace' ? `Sprout loads it as ${spacePlugin(namespace)}:${name} in every conversation on the shared host that a member of ${namespace} starts from now on` : `it fills the chief of staff slot once skills.chief at ${SPROUT} names ${ESTATE}:${name}`}` };
}
