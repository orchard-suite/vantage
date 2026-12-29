/**
 * What Sprout takes from a skill written in the hub (VAN-5042 point 16):
 * its text, and nothing that adds a tool or a power. A skill whose header
 * asks for a tool, a hook, a tool server, or another model's permissions is
 * refused with the reason, and so is one whose text runs a command as it
 * loads: Claude Code runs those with nobody asked, in the chat of whoever
 * uses the skill.
 */
import { parse } from 'yaml';

/** The most text one skill holds. */
export const SKILL_MAX_CHARS = 200_000;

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

/** A command Claude Code runs as it loads a skill: an exclamation mark before inline code, or a fence marked with one. */
const RUNS = /(^|\s)!`|```!/m;

export interface SkillHead {
  readonly description: string;
  /** Why the skill is refused, when it asks for a tool or a power. */
  readonly refused?: string;
}

/** The header of a skill's text: its description, and a refusal when it asks for more than text. */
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
  const why = [...asks.map((k) => `${POWERS[k]} (${k})`), ...(RUNS.test(text) ? ['it runs a command as it loads (an exclamation mark before code)'] : [])];
  const description = typeof h['description'] === 'string' ? h['description'].trim().slice(0, 1024) : '';
  return {
    description,
    ...(why.length ? { refused: `a skill adds no tool and no power, and ${why.join(', ')}` } : {}),
  };
}
