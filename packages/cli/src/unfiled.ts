/**
 * `vantage unfiled`: a repository's check that every commit of a branch
 * names an item, where its space asks one of every change (VAN-3201). It
 * reads the space's rule and changes nothing, so any pipeline or landing
 * can run it. Where only a new feature needs an item it always passes.
 */
import { type Rest } from '@vantage/mcp';

export const UNFILED_HELP = `  unfiled --space <slug>  Before a branch merges: fails, naming each commit with no work item, where the space asks one of
                  every change, and passes where it does not. --range origin/main..HEAD picks the commits. It signs in as
                  vantage login does, or by VANTAGE_HUB_URL and VANTAGE_HUB_TOKEN.`;

/** How many commits one call sends. */
const PAGE = 500;

/** The commits of a range, with their messages. Merges are left out: the work is in what they bring. */
export function commitsIn(range: string, dir: string): { readonly sha: string; readonly message: string }[] {
  const r = Bun.spawnSync(['git', '-C', dir, 'log', '--no-merges', '-z', '--format=%H%n%B', range, '--']);
  if (r.exitCode !== 0) throw new Error(r.stderr.toString().trim() || `git could not read ${range}`);
  return r.stdout
    .toString()
    .split('\0')
    .filter(Boolean)
    .map((c) => ({ sha: c.slice(0, 40), message: c.slice(41, 20_000).trimEnd() }));
}

export async function unfiledCommand(rest: Rest, space: string, range: string, dir = process.cwd()): Promise<number> {
  const commits = commitsIn(range, dir);
  const missing: { sha: string; title: string }[] = [];
  for (let i = 0; i < commits.length; i += PAGE) {
    const got = (await (await rest('POST', `/workspaces/${encodeURIComponent(space)}/unfiled`, { commits: commits.slice(i, i + PAGE) })).json()) as { unfiled: { sha: string; title: string }[] };
    missing.push(...got.unfiled);
  }
  if (!missing.length) return 0;
  console.error(`${space} asks a work item of every change, and ${missing.length === 1 ? 'this commit names' : 'these commits name'} none:\n${missing.map((m) => `  ${m.sha.slice(0, 9)} ${m.title}`).join('\n')}\nFile the work, then name it in a commit's message (Work: <key>).`);
  return 1;
}
