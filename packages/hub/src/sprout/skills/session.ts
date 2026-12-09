/**
 * The skills a conversation loads (VAN-5042 point 16). At its first session
 * a conversation takes the newest version of each skill its person may use:
 * the marketplace's, the estate's own, and those of each team workspace
 * they belong to that writes skills. It keeps those versions, by id, until
 * it ends, so every later session of it loads the same. Each session gets
 * them as local plugins Claude Code reads, one a source, holding only
 * skills and commands: no tool server, hook, or agent reaches it.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, normalize } from 'node:path';
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { memberWorkspaces } from '../../authz.ts';
import { sproutSettings } from '../settings.ts';
import { liveSkills, skillsById, type SkillKind, type SkillRow } from './store.ts';

/** A skill as a session loads it. */
export interface LoadedSkill {
  readonly id: string;
  readonly namespace: string;
  readonly kind: SkillKind;
  readonly name: string;
  readonly files: Readonly<Record<string, string>>;
  readonly scripts: readonly string[];
}

/** A local plugin, as Claude Code's options name one. */
export interface LocalPlugin {
  readonly type: 'local';
  readonly path: string;
  /** Claude Code reads no tool server from it. */
  readonly skipMcpDiscovery: true;
}

const loaded = (r: SkillRow): LoadedSkill => ({ id: r.id, namespace: r.namespace, kind: r.kind, name: r.name, files: r.files, scripts: r.scripts });

/** The newest version of each skill a person may use now. */
export async function skillsFor(ctx: AppContext, p: Principal): Promise<SkillRow[]> {
  const [rows, settings, mine] = await Promise.all([liveSkills(ctx.db, p.orgId), sproutSettings(ctx.db, p.orgId), memberWorkspaces(ctx.db, p)]);
  const teams = new Set(mine.filter((w) => w.kind === 'team' && settings.workspaces.has(w.id)).map((w) => w.id));
  return rows.filter((r) => !r.refused && (r.workspace_id === null || teams.has(r.workspace_id)));
}

/** The skills a conversation loads: those it began with, or, at its first session, the newest, which it keeps. */
export async function conversationSkills(ctx: AppContext, p: Principal, conversationId: string): Promise<LoadedSkill[]> {
  const [row] = await ctx.db.query<{ skills: string[] | null }>('select skills from sprout_conversations where id = $1', [conversationId]);
  if (row?.skills) return (await skillsById(ctx.db, p.orgId, row.skills)).map(loaded);
  const now = await skillsFor(ctx, p);
  // Two sessions that open at once keep one set: the first to write it.
  const kept = await ctx.db.query<{ skills: string[] }>('update sprout_conversations set skills = $2 where id = $1 and skills is null returning skills', [conversationId, now.map((r) => r.id)]);
  if (kept.length) return now.map(loaded);
  return conversationSkills(ctx, p, conversationId);
}

/** A path inside its skill, or undefined for one that would leave it. */
function inside(root: string, path: string): string | undefined {
  const at = normalize(join(root, path));
  return at.startsWith(`${root}/`) ? at : undefined;
}

/** Writes the skills as local plugins under `dir`, one a source, and answers them for Claude Code's options. */
export async function writePlugins(dir: string, skills: readonly LoadedSkill[]): Promise<LocalPlugin[]> {
  const spaces = [...new Set(skills.map((s) => s.namespace))].sort();
  for (const ns of spaces) {
    const root = join(dir, ns);
    await mkdir(join(root, '.claude-plugin'), { recursive: true });
    await writeFile(join(root, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: ns, version: '1.0.0', description: `Skills Sprout loads from ${ns}` }));
  }
  for (const s of skills) {
    const base = s.kind === 'skill' ? join(dir, s.namespace, 'skills', s.name) : join(dir, s.namespace, 'commands');
    for (const [path, text] of Object.entries(s.files)) {
      const at = inside(base, path);
      if (!at) continue;
      await mkdir(dirname(at), { recursive: true });
      await writeFile(at, text);
    }
  }
  return spaces.map((ns) => ({ type: 'local', path: join(dir, ns), skipMcpDiscovery: true }));
}

/** What Sprout is told of its skills that carry scripts, when any do. */
export function skillsNote(skills: readonly LoadedSkill[]): string | undefined {
  const with_ = skills.filter((s) => s.scripts.length);
  if (!with_.length) return undefined;
  return `These skills come with scripts, which run only on a scratch computer, and this session has none: ${with_.map((s) => `${s.namespace}:${s.name}`).join(', ')}. Follow their text; where a step runs a script, say it cannot run here and offer what you can do instead.`;
}
