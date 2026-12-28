/**
 * Runs a bench again as a program a person is waiting on. macOS gives what
 * an agent or a background shell starts a lower place in line for the
 * processor, and beside other work it then runs several times slower, by
 * an amount that changes minute to minute: a run would time that and not
 * the hub. Only launchd starts a process outside that, so on macOS the
 * bench is a launchd job of its own for as long as it runs. Elsewhere it
 * is a plain child.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, openSync, readSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** What of this process's environment a bench needs; the rest, which may hold a person's keys, stays here and never reaches a file. */
const PASSED = ['PATH', 'HOME', 'USER', 'TMPDIR', 'LANG', 'TZ', 'DOCKER_HOST', 'DOCKER_CONTEXT', 'DOCKER_CONFIG'];
/** The process a launchd job works for, so it ends when that does. */
const FOR = 'BENCH_FOR';
const LOOK_MS = 300;
const SIGNALS = ['SIGINT', 'SIGTERM'] as const;

const text = (s: string): string => `<string>${s.replaceAll('&', '&amp;').replaceAll('<', '&lt;')}</string>`;
const launchctl = (...args: string[]): { ok: boolean; out: string } => {
  const r = spawnSync('launchctl', args, { encoding: 'utf8' });
  return { ok: r.status === 0, out: r.stdout + r.stderr };
};

/** Prints what a file gained since the last call. */
function follower(file: string, to: NodeJS.WriteStream): () => void {
  const fd = openSync(file, 'a+');
  const chunk = Buffer.alloc(1 << 16);
  let at = 0;
  return () => {
    for (let n = readSync(fd, chunk, 0, chunk.length, at); n > 0; n = readSync(fd, chunk, 0, chunk.length, at)) {
      at += n;
      to.write(Uint8Array.from(chunk.subarray(0, n)));
    }
  };
}

/** Runs a command with these variables beside its own, its output as this process's, and answers its exit code. */
export async function inForeground(command: readonly string[], env: Readonly<Record<string, string>>): Promise<number> {
  if (process.platform !== 'darwin') {
    const child = Bun.spawn([...command], { env: { ...process.env, ...env }, stdio: ['inherit', 'inherit', 'inherit'] });
    for (const signal of SIGNALS) process.on(signal, () => child.kill(signal));
    return child.exited;
  }
  const dir = mkdtempSync(join(tmpdir(), 'bench-'));
  const files = { out: join(dir, 'out'), err: join(dir, 'err'), plist: join(dir, 'job.plist') };
  const label = `bench.${process.pid}`;
  const passed = Object.fromEntries(PASSED.flatMap((k) => (process.env[k] === undefined ? [] : [[k, process.env[k]]])));
  const vars = Object.entries<string>({ ...passed, ...env, [FOR]: String(process.pid) }).map(([k, v]) => `<key>${k}</key>${text(v)}`).join('');
  writeFileSync(files.plist, `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>Label</key>${text(label)}<key>ProcessType</key><string>Interactive</string><key>RunAtLoad</key><true/><key>WorkingDirectory</key>${text(process.cwd())}<key>ProgramArguments</key><array>${command.map(text).join('')}</array><key>EnvironmentVariables</key><dict>${vars}</dict><key>StandardOutPath</key>${text(files.out)}<key>StandardErrorPath</key>${text(files.err)}</dict></plist>`);
  const follow = [follower(files.out, process.stdout), follower(files.err, process.stderr)];
  const domain = `gui/${process.getuid!()}`;
  const job = `${domain}/${label}`;
  const pid = (): number => Number(/^\s*pid = (\d+)/m.exec(launchctl('print', job).out)?.[1] ?? NaN);
  try {
    const started = launchctl('bootstrap', domain, files.plist);
    if (!started.ok) throw new Error(`the bench could not start as a job of its own, which it needs a signed-in desktop for: ${started.out.trim()}`);
    for (const signal of SIGNALS) process.on(signal, () => {
      const to = pid();
      if (!Number.isNaN(to)) process.kill(to, signal);
    });
    for (;;) {
      await Bun.sleep(LOOK_MS);
      const now = launchctl('print', job).out;
      for (const f of follow) f();
      const code = /last exit code = (\d+)/.exec(now)?.[1];
      if (!/^\s*pid = \d+/m.test(now) && (code !== undefined || !/state = /.test(now) || /last terminating signal/.test(now))) return Number(code ?? 1);
    }
  } finally {
    launchctl('bootout', job);
    rmSync(dir, { recursive: true, force: true });
  }
}

/** In a job: calls `stop` once the process it works for is gone, since nobody is left to read what it prints. */
export function whenLeft(stop: () => void): void {
  const parent = Number(process.env[FOR] ?? NaN);
  if (Number.isNaN(parent)) return;
  const look = setInterval(() => {
    try {
      process.kill(parent, 0);
    } catch {
      clearInterval(look);
      stop();
    }
  }, 2_000);
  look.unref();
}
