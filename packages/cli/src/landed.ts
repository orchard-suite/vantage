/**
 * The `landed` command the plugin's Stop hook runs (VAN-5035): the commits
 * this session's transcript shows it made, the ones of them that landed on
 * the default branch, and the items of the repository's kinds they name;
 * it prints the hook's answer that stops the turn once, or nothing.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { commitsIn, landedCheck, landedIn, restOf, type HubLink } from '@vantage/mcp';

const git = (root: string, args: readonly string[]): { ok: boolean; out: string } => {
  const r = spawnSync('git', ['-C', root, ...args], { encoding: 'utf8', timeout: 2_000 });
  return { ok: r.status === 0, out: r.stdout ?? '' };
};

/** The branch commits land on: the remote's default, else main. */
function landingRef(root: string): string {
  const head = git(root, ['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD']);
  return head.ok && head.out.trim() ? head.out.trim() : 'refs/remotes/origin/main';
}

/** When the session began: the first time its transcript records. */
export function sessionStart(transcript: string): string | undefined {
  return /"timestamp"\s*:\s*"([^"]+)"/.exec(transcript)?.[1];
}

/**
 * The messages of the commits this session landed: each one the
 * transcript shows git printing, and each one on the landing branch since
 * the session began whose subject the transcript holds, which finds a
 * commit made quietly or rewritten before it landed.
 */
export function landedMessages(root: string, transcript: string): string[] {
  const onto = landingRef(root);
  const shas = new Set(commitsIn(transcript).flatMap((sha) => (git(root, ['merge-base', '--is-ancestor', sha, onto]).ok ? [git(root, ['rev-parse', sha]).out.trim()] : [])));
  const since = sessionStart(transcript);
  if (since) {
    const log = git(root, ['log', onto, `--since=${since}`, '--no-merges', '--format=%H%x1f%s%x1e']);
    for (const row of log.out.split('\x1e')) {
      const [sha, subject] = row.trim().split('\x1f');
      if (sha && subject && subject.length >= 12 && (transcript.includes(subject) || transcript.includes(JSON.stringify(subject).slice(1, -1)))) shas.add(sha);
    }
  }
  return [...shas].flatMap((sha) => {
    const msg = git(root, ['log', '-1', '--format=%B', sha]);
    return msg.ok ? [msg.out] : [];
  });
}

export interface LandedFlags {
  readonly root: string;
  readonly transcript: string;
  readonly hub: string;
  readonly workspace: string;
  readonly kinds: readonly string[];
}

/** The hook's JSON answer, or nothing. */
export async function landedCommand(link: HubLink, f: LandedFlags): Promise<string> {
  if (!existsSync(f.transcript)) return '';
  const landed = landedIn(landedMessages(f.root, readFileSync(f.transcript, 'utf8')), f.kinds);
  if (!landed.length) return '';
  const rest = restOf(link, (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(4_000) }));
  const reason = await landedCheck(rest, f.hub, f.workspace, landed);
  return reason ? JSON.stringify({ decision: 'block', reason }) : '';
}
