/**
 * Sprout's skills as text (VAN-5002, VAN-5042 point 16):
 *
 * - `skills`: the catalog. Every skill and command Sprout may load, by the
 *   name it calls it, with where it came from, its version, how often it
 *   was used in the last 30 days, its scripts, and why one is not loaded.
 * - `skills/<plugin>/<name>`: one skill's text, its SKILL.md. A
 *   marketplace's are read only: they change in the marketplace.
 *   `skills/estate/<name>` is the estate's own, which an admin writes, so
 *   an admin promotes a workspace's skill by writing its text there.
 *   `skills/<workspace>/<name>` is a workspace's own, which its owner or
 *   an admin writes once an admin turns its skills on at `sprout`.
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
import { ESTATE } from './names.ts';
import { liveSkill, liveSkills, retireSkill, saveSkill, skillUses, textDigest, type SkillRow } from './store.ts';
import { can } from '../../roles.ts';

/** The address of the catalog; a skill is under it. */
export const SKILLS = 'skills';
const NAME = /^[a-z0-9][a-z0-9-]{0,63}$/;
const DAY_MS = 86_400_000;

/** The skills a person may see: the marketplace's, the estate's, and those of the workspaces they belong to; an admin sees all. */
async function visible(ctx: AppContext, p: Principal): Promise<SkillRow[]> {
  const rows = await liveSkills(ctx.db, p.orgId);
  if (can(p, 'sprout', 'read')) return rows;
  const mine = new Set((await memberWorkspaces(ctx.db, p)).map((w) => w.id));
  return rows.filter((r) => r.workspace_id === null || mine.has(r.workspace_id));
}

async function catalogThing(ctx: AppContext, p: Principal): Promise<{ address: string; version: string; text: string }> {
  const [rows, uses] = await Promise.all([visible(ctx, p), skillUses(ctx.db, p.orgId, new Date(Date.now() - 30 * DAY_MS))]);
  const entry = (r: SkillRow): Record<string, unknown> => ({
    name: `${r.namespace}:${r.name}`,
    ...(r.kind === 'command' ? { kind: 'command' } : {}),
    from: r.origin === 'workspace' ? `space ${r.namespace}` : r.origin === 'estate' ? 'the estate' : `marketplace plugin ${r.namespace}`,
    version: r.version,
    'uses, 30 days': uses.get(`${r.namespace}:${r.name}`) ?? 0,
    ...(r.description ? { description: r.description } : {}),
    ...(r.scripts.length ? { scripts: `${r.scripts.join(', ')}: they run only on a session's scratch computer, so here Sprout reads the text and says its scripts cannot run` } : {}),
    ...(r.refused ? { 'not loaded': r.refused } : {}),
  });
  const body = rows.length ? stringify({ skills: rows.map(entry) }, { lineWidth: 0 }) : 'skills: []\n';
  const text = `# Every skill and command Sprout may load. Read one at ${SKILLS}/<plugin>/<name>. Where they come from is set at ${SPROUT}.\n${body}`;
  return { address: SKILLS, version: (await sha256(text)).slice(0, 16), text };
}

/** A skill's place: whose it is, and whether the caller may change it. */
async function placeOf(ctx: AppContext, p: Principal, namespace: string, write: boolean): Promise<{ origin: 'estate' | 'workspace' | 'marketplace'; workspaceId?: string }> {
  if (namespace === ESTATE) {
    if (write && !can(p, 'sprout', 'act')) throw forbidden("only an admin writes the estate's own skills");
    return { origin: 'estate' };
  }
  const market = (await liveSkills(ctx.db, p.orgId, 'marketplace')).some((r) => r.namespace === namespace);
  if (market) {
    if (write) throw badRequest(`${namespace} is a marketplace plugin; its skills change in the marketplace. To change one for this estate, write it at ${SKILLS}/${ESTATE}/<name>`);
    return { origin: 'marketplace' };
  }
  const ws = await workspaceAt(ctx, p, namespace, write ? 'author' : 'viewer');
  if (!write) return { origin: 'workspace', workspaceId: ws.id };
  if (!(await sproutSettings(ctx.db, p.orgId)).workspaces.has(ws.id)) throw forbidden(`${ws.slug} does not write skills; an admin turns them on under skills.workspaces at ${SPROUT}`);
  if (!isWorkspaceOwner(p, ws)) throw forbidden(`only ${ws.slug}'s owner or an admin writes its skills`);
  return { origin: 'workspace', workspaceId: ws.id };
}

function split(path: string): { namespace: string; name: string } {
  const [namespace, name, ...more] = path.split('/');
  if (!namespace || !name || more.length || !NAME.test(name)) throw badRequest(`${SKILLS}/${path} is not a skill's address; it is ${SKILLS}/<plugin>/<name>, the name lower case letters, digits, and hyphens`);
  return { namespace, name };
}

async function skillThing(ctx: AppContext, p: Principal, path: string): Promise<{ address: string; version: string; text: string }> {
  const { namespace, name } = split(path);
  const place = await placeOf(ctx, p, namespace, false);
  const row = (await liveSkill(ctx.db, p.orgId, namespace, 'skill', name)) ?? (await liveSkill(ctx.db, p.orgId, namespace, 'command', name));
  if (!row || (place.workspaceId && row.workspace_id !== place.workspaceId)) throw new HttpError(404, `${SKILLS}/${path} is not a skill; read ${SKILLS} for the catalog`);
  const own = row.files[row.kind === 'skill' ? 'SKILL.md' : `${name}.md`] ?? '';
  const others = Object.keys(row.files).filter((f) => f !== 'SKILL.md');
  const note = [row.refused ? `<!-- Not loaded: ${row.refused} -->` : '', others.length && row.kind === 'skill' ? `<!-- Beside it: ${others.join(', ')} -->` : '', row.scripts.length ? `<!-- Scripts it cannot run here: ${row.scripts.join(', ')} -->` : ''].filter(Boolean);
  const text = note.length ? `${own.trimEnd()}\n\n${note.join('\n')}\n` : own;
  return { address: `${SKILLS}/${path}`, version: String(row.version), text };
}

export async function skillsThing(ctx: AppContext, p: Principal, path: string | undefined): Promise<{ address: string; version: string; text: string }> {
  return path ? skillThing(ctx, p, path) : catalogThing(ctx, p);
}

/** Saves a skill the estate or a workspace writes, or retires it with an empty text. */
export async function writeSkill(ctx: AppContext, p: Principal, path: string | undefined, text: string): Promise<ChangeResult> {
  if (!path) throw badRequest(`${SKILLS} is the catalog and reads only; write one skill at ${SKILLS}/<plugin>/<name>`);
  const { namespace, name } = split(path);
  const place = await placeOf(ctx, p, namespace, true);
  const address = `${SKILLS}/${path}`;
  // A read's notes are the hub's, never the skill's.
  const body = text.replace(/\n*<!-- (Not loaded|Beside it|Scripts it cannot run here): [^\n]*-->\n?/g, '\n').trim();
  if (!body) {
    const gone = await retireSkill(ctx.db, p.orgId, namespace, 'skill', name);
    if (gone) await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'sprout.skill.retire', surface: p.surface, target: address });
    return { address, status: gone ? 'saved' : 'unchanged', version: '', message: gone ? `retired ${address}; a conversation that starts from now on does not load it` : `${address} is not a skill` };
  }
  if (body.length > SKILL_MAX_CHARS) throw badRequest(`a skill holds at most ${SKILL_MAX_CHARS} characters; this one has ${body.length}`);
  const head = skillHead(body);
  if (head.refused) throw badRequest(`${address} is refused: ${head.refused}. Sprout's tools are its grant, and a skill only guides how it uses them`);
  if (!head.description) throw badRequest(`${address} needs a description in its header, which is how Sprout knows when to use it:\n---\nname: ${name}\ndescription: When to use it, in a sentence.\n---`);
  const files = { 'SKILL.md': `${body}\n` };
  const { row, changed } = await saveSkill(ctx.db, p.orgId, { origin: place.origin === 'marketplace' ? 'estate' : place.origin, namespace, ...(place.workspaceId ? { workspaceId: place.workspaceId } : {}), kind: 'skill', name, digest: await textDigest(files), description: head.description, files, scripts: [], authorId: p.userId });
  if (!changed) return { address, status: 'unchanged', version: String(row.version), message: `${address} already says that; version ${row.version} is live` };
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'sprout.skill.save', surface: p.surface, target: address, details: { before: row.version > 1 ? row.version - 1 : null, version: row.version } });
  return { address, status: 'saved', version: String(row.version), message: `saved ${address} as version ${row.version}; Sprout loads it as ${namespace}:${name} in every conversation that starts from now on${place.origin === 'workspace' ? ` for a member of ${namespace}` : ''}` };
}
