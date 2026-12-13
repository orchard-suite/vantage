/**
 * The `landed` command the plugin's Stop hook runs (VAN-5035): the commits
 * this session's transcript shows it made, the ones of them that landed on
 * the default branch, and the items of the repository's kinds they name;
 * it prints the hook's answer that stops the turn once, or nothing. What
 * it asked is kept per session in the cache, so an item is named again
 * only after a new commit for it lands (VAN-3136).
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { answeredIn, commitsIn, landedCheck, landedIn, remember, restOf, unasked, writtenIn, type Asked, type HubLink, type LandedCommit } from '@vantage/mcp';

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
 * the session began whose subject is in what the session wrote, which
 * finds a commit made quietly or rewritten before it landed. A subject
 * only a tool printed, as a log does, is another session's commit.
 */
export function landedCommits(root: string, transcript: string): LandedCommit[] {
  const onto = landingRef(root);
  const shas = new Set(commitsIn(transcript).flatMap((sha) => (git(root, ['merge-base', '--is-ancestor', sha, onto]).ok ? [git(root, ['rev-parse', sha]).out.trim()] : [])));
  const since = sessionStart(transcript);
  if (since) {
    const written = writtenIn(transcript);
    const log = git(root, ['log', onto, `--since=${since}`, '--no-merges', '--format=%H%x1f%s%x1e']);
    for (const row of log.out.split('\x1e')) {
      const [sha, subject] = row.trim().split('\x1f');
      if (sha && subject && subject.length >= 12 && written.includes(subject)) shas.add(sha);
    }
  }
  return [...shas].flatMap((sha) => {
    const msg = git(root, ['log', '-1', '--format=%B', sha]);
    return msg.ok ? [{ sha, message: msg.out }] : [];
  });
}

/** How long a session's memory of what it asked is kept. */
const ASKED_DAYS = 14;

/** Where a session keeps what its Stop hook asked: one file per transcript, under the cache. */
export function askedFile(transcript: string, env: NodeJS.ProcessEnv = process.env): string {
  const base = env['XDG_CACHE_HOME'] || join(homedir(), '.cache');
  return join(base, 'vantage', 'landed', `${createHash('sha256').update(transcript).digest('hex').slice(0, 24)}.json`);
}

function readAsked(file: string): Asked {
  try {
    const v: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
    return Object.fromEntries(Object.entries(v).filter((e): e is [string, string[]] => Array.isArray(e[1]) && e[1].every((x) => typeof x === 'string')));
  } catch {
    return {};
  }
}

/** Keeps what the session was asked, and drops the memory of sessions long gone. */
function writeAsked(file: string, asked: Asked): void {
  const dir = join(file, '..');
  mkdirSync(dir, { recursive: true });
  writeFileSync(file, JSON.stringify(asked));
  const old = Date.now() - ASKED_DAYS * 86_400_000;
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    if (statSync(p).mtimeMs < old) rmSync(p, { force: true });
  }
}

export interface LandedFlags {
  readonly root: string;
  readonly transcript: string;
  readonly hub: string;
  readonly workspace: string;
}

/** The hook's JSON answer, or nothing. */
export async function landedCommand(link: HubLink, f: LandedFlags): Promise<string> {
  if (!existsSync(f.transcript)) return '';
  const file = askedFile(f.transcript);
  const asked = readAsked(file);
  const transcript = readFileSync(f.transcript, 'utf8');
  const fresh = unasked(landedIn(landedCommits(f.root, transcript)), asked);
  // An item the session already answered for on the hub since its landing is not asked again.
  const answered = answeredIn(transcript, fresh);
  const landed = fresh.filter((l) => !answered.has(l.key));
  if (!landed.length) return '';
  const rest = restOf(link, (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(4_000) }));
  const stop = await landedCheck(rest, f.hub, f.workspace, landed);
  if (!stop) return '';
  writeAsked(file, remember(asked, landed, stop.named));
  return JSON.stringify({ decision: 'block', reason: stop.reason });
}
