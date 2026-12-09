/**
 * What Sprout takes from a skill or a command (VAN-5042 point 16): its text,
 * and nothing that adds a tool or a power. A skill whose header asks for a
 * tool, a hook, a tool server, or another model's permissions is refused
 * with the reason; a file beside it that would run as a program is kept
 * out and named as a script, which runs only on a session's scratch
 * computer (ORC-0071).
 */
import { parse } from 'yaml';

/** The most text one skill brings, all its files together. */
export const SKILL_MAX_CHARS = 200_000;
/** The most files one skill brings. */
export const SKILL_MAX_FILES = 50;

/** Header keys that would give Sprout a tool or a power, and why each is refused. */
const POWERS: Readonly<Record<string, string>> = {
  'allowed-tools': 'it asks for tools',
  'disallowed-tools': 'it changes which tools Sprout holds',
  tools: 'it asks for tools',
  hooks: 'it brings hooks',
  mcpServers: 'it brings a tool server',
  'mcp-servers': 'it brings a tool server',
  'permission-mode': 'it changes what Sprout may do without asking',
  permissionMode: 'it changes what Sprout may do without asking',
};

/** Files Sprout reads as text: everything else beside a skill is a script it cannot run here. */
const TEXT = /\.(md|markdown|txt|ya?ml|json|csv|tsv|xml|html?)$/i;

export interface SkillHead {
  readonly name?: string;
  readonly description: string;
  /** Why the skill is not loaded, when it asks for a tool or a power. */
  readonly refused?: string;
}

/** The header of a skill's or a command's text: its name, its description, and a refusal when it asks for more than text. */
export function skillHead(text: string): SkillHead {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text);
  if (!m) return { description: '' };
  let head: unknown;
  try {
    head = parse(m[1]!);
  } catch (err) {
    return { description: '', refused: `its header does not read as YAML: ${(err as Error).message}` };
  }
  if (!head || typeof head !== 'object') return { description: '' };
  const h = head as Record<string, unknown>;
  const asks = Object.keys(POWERS).filter((k) => h[k] !== undefined && h[k] !== null && !(Array.isArray(h[k]) && (h[k] as unknown[]).length === 0) && h[k] !== '');
  const description = typeof h['description'] === 'string' ? h['description'].trim().slice(0, 1024) : '';
  return {
    ...(typeof h['name'] === 'string' ? { name: h['name'] } : {}),
    description,
    ...(asks.length ? { refused: `a skill adds no tool and no power, and ${asks.map((k) => `${POWERS[k]} (${k})`).join(', ')}` } : {}),
  };
}

/** Sorts a skill's files into text Sprout reads and scripts it cannot run, and refuses one too big to load. */
export function sortFiles(paths: readonly string[]): { readonly text: readonly string[]; readonly scripts: readonly string[]; readonly refused?: string } {
  const text = paths.filter((p) => TEXT.test(p));
  const scripts = paths.filter((p) => !TEXT.test(p));
  return { text, scripts, ...(text.length > SKILL_MAX_FILES ? { refused: `it holds ${text.length} files; a skill holds at most ${SKILL_MAX_FILES}` } : {}) };
}

/** A refusal for text too long to load, when it is. */
export const tooLong = (files: Readonly<Record<string, string>>): string | undefined => {
  const n = Object.values(files).reduce((a, t) => a + t.length, 0);
  return n > SKILL_MAX_CHARS ? `its files hold ${n} characters; a skill holds at most ${SKILL_MAX_CHARS}` : undefined;
};
