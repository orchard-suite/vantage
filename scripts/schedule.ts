/**
 * A job of Vantage's own on the machine that keeps it, through launchd, on
 * macOS: the eval run's (`eval-schedule.ts`) and the guide pictures'
 * (`picture-schedule.ts`). A time the machine sleeps through runs when it
 * wakes.
 */
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export interface Job {
  /** Its name in launchd. */
  readonly label: string;
  /** The script it runs, in the checkout's `scripts`, and what it is told. */
  readonly run: readonly [string, ...string[]];
  /** Every so many seconds, or each day at an hour of the machine's own clock. */
  readonly when: { readonly every: number } | { readonly hour: number };
  /** The folder it keeps its things in; its own words go to `logs/schedule.log` there. */
  readonly home: string;
}

/** Where the schedule's own words go, beside each run's log. */
export const logOf = (home: string): string => join(home, 'logs', 'schedule.log');

const xml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The launchd job that runs a script of a checkout, with the tools this shell finds. */
export function plist(job: Job, checkout: string, bun: string, path: string): string {
  const string = (s: string): string => `<string>${xml(s)}</string>`;
  const [script, ...told] = job.run;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    `  <key>Label</key>${string(job.label)}`,
    `  <key>ProgramArguments</key><array>${[bun, join(checkout, 'scripts', script), ...told].map(string).join('')}</array>`,
    `  <key>WorkingDirectory</key>${string(checkout)}`,
    `  <key>EnvironmentVariables</key><dict><key>PATH</key>${string(path)}</dict>`,
    'every' in job.when ? `  <key>StartInterval</key><integer>${job.when.every}</integer>` : `  <key>StartCalendarInterval</key><dict><key>Hour</key><integer>${job.when.hour}</integer><key>Minute</key><integer>0</integer></dict>`,
    // What it starts may go on apart from it.
    '  <key>AbandonProcessGroup</key><true/>',
    `  <key>StandardOutPath</key>${string(logOf(job.home))}`,
    `  <key>StandardErrorPath</key>${string(logOf(job.home))}`,
    '</dict>',
    '</plist>',
    '',
  ].join('\n');
}

function launchctl(...args: string[]): { ok: boolean; said: string } {
  const run = Bun.spawnSync(['launchctl', ...args], { stdout: 'pipe', stderr: 'pipe' });
  return { ok: run.exitCode === 0, said: `${run.stdout.toString()}${run.stderr.toString()}`.trim() };
}

/** The main checkout of the repository a tree belongs to: a worktree comes and goes, and the schedule outlives it. */
export function checkoutOf(tree: string): string {
  const common = Bun.spawnSync(['git', 'rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: tree }).stdout.toString().trim();
  if (!common) throw new Error(`${tree} is not in a git checkout`);
  return dirname(common);
}

/** Installs the job or refreshes it; `--remove` takes it off this machine, and `--now` also starts it. `says` tells what it does. */
export function schedule(job: Job, argv: readonly string[], says: string): void {
  if (process.platform !== 'darwin') throw new Error('this schedule is kept by launchd, on macOS');
  const domain = `gui/${process.getuid?.() ?? ''}`;
  const file = join(homedir(), 'Library', 'LaunchAgents', `${job.label}.plist`);
  launchctl('bootout', `${domain}/${job.label}`);
  if (argv.includes('--remove')) {
    rmSync(file, { force: true });
    console.log(`${job.label}: removed`);
    return;
  }
  const checkout = checkoutOf(join(import.meta.dir, '..'));
  mkdirSync(dirname(file), { recursive: true });
  mkdirSync(join(job.home, 'logs'), { recursive: true });
  writeFileSync(file, plist(job, checkout, process.execPath, process.env['PATH'] ?? '/usr/bin:/bin'));
  const loaded = launchctl('bootstrap', domain, file);
  if (!loaded.ok || !existsSync(file)) throw new Error(`launchctl could not load ${file}: ${loaded.said}`);
  console.log(`${job.label}: ${says}, from ${checkout}; its words go to ${logOf(job.home)}`);
  if (!argv.includes('--now')) return;
  const kicked = launchctl('kickstart', `${domain}/${job.label}`);
  if (!kicked.ok) throw new Error(`launchctl could not start it: ${kicked.said}`);
  console.log(`${job.label}: asked now`);
}
