/**
 * The eval run's schedule (VAN-5061). The evals judge main once a day,
 * whoever landed and however, and again when a fix lands while a case holds:
 * the runner's machine asks `eval-run.ts --main` each hour, from its checkout
 * of Vantage, and that starts a run only when one is due. The run itself
 * exports main and judges it with main's own code.
 *
 *   bun scripts/eval-schedule.ts            install or refresh the schedule on this machine
 *   bun scripts/eval-schedule.ts --now      install it, and start a run now
 *   bun scripts/eval-schedule.ts --remove   take it off this machine
 *
 * It runs on macOS, through launchd. An hour the machine sleeps through
 * runs when it wakes, and the next run covers all that landed since.
 */
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { HOME } from './eval-run.ts';

/** The schedule's name in launchd. */
export const LABEL = 'org.orchard-suite.vantage.eval-run';
/** How often the schedule asks whether a run is due. */
export const EVERY_SECONDS = 3600;

/** Where the schedule's own words go, beside each run's log. */
const logOf = (home: string): string => join(home, 'logs', 'schedule.log');

const xml = (text: string): string => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The launchd job that asks each hour for a run of main, from a checkout, with the tools this shell finds. */
export function plist(checkout: string, bun: string, path: string, home: string): string {
  const string = (s: string): string => `<string>${xml(s)}</string>`;
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
    '<plist version="1.0">',
    '<dict>',
    `  <key>Label</key>${string(LABEL)}`,
    `  <key>ProgramArguments</key><array>${string(bun)}${string(join(checkout, 'scripts', 'eval-run.ts'))}${string('--main')}</array>`,
    `  <key>WorkingDirectory</key>${string(checkout)}`,
    `  <key>EnvironmentVariables</key><dict><key>PATH</key>${string(path)}</dict>`,
    `  <key>StartInterval</key><integer>${EVERY_SECONDS}</integer>`,
    // The run goes on apart from the job that starts it.
    '  <key>AbandonProcessGroup</key><true/>',
    `  <key>StandardOutPath</key>${string(logOf(home))}`,
    `  <key>StandardErrorPath</key>${string(logOf(home))}`,
    '</dict>',
    '</plist>',
    '',
  ].join('\n');
}

const fileOf = (): string => join(homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`);

function launchctl(...args: string[]): { ok: boolean; said: string } {
  const run = Bun.spawnSync(['launchctl', ...args], { stdout: 'pipe', stderr: 'pipe' });
  return { ok: run.exitCode === 0, said: `${run.stdout.toString()}${run.stderr.toString()}`.trim() };
}

/** The main checkout of the repository a tree belongs to: a worktree comes and goes, and the schedule outlives it. */
function checkoutOf(tree: string): string {
  const common = Bun.spawnSync(['git', 'rev-parse', '--path-format=absolute', '--git-common-dir'], { cwd: tree }).stdout.toString().trim();
  if (!common) throw new Error(`${tree} is not in a git checkout`);
  return dirname(common);
}

function main(argv: readonly string[]): number {
  if (process.platform !== 'darwin') throw new Error('the eval schedule is kept by launchd, on macOS');
  const domain = `gui/${process.getuid?.() ?? ''}`;
  const file = fileOf();
  launchctl('bootout', `${domain}/${LABEL}`);
  if (argv.includes('--remove')) {
    rmSync(file, { force: true });
    console.log('eval schedule: removed');
    return 0;
  }
  const checkout = checkoutOf(join(import.meta.dir, '..'));
  mkdirSync(dirname(file), { recursive: true });
  mkdirSync(join(HOME, 'logs'), { recursive: true });
  writeFileSync(file, plist(checkout, process.execPath, process.env['PATH'] ?? '/usr/bin:/bin', HOME));
  const loaded = launchctl('bootstrap', domain, file);
  if (!loaded.ok || !existsSync(file)) throw new Error(`launchctl could not load ${file}: ${loaded.said}`);
  console.log(`eval schedule: each hour it asks for a run of main, from ${checkout}, and one starts when due: once a day, and when a fix lands while a case holds; its words go to ${logOf(HOME)}`);
  if (argv.includes('--now')) {
    const kicked = launchctl('kickstart', `${domain}/${LABEL}`);
    if (!kicked.ok) throw new Error(`launchctl could not start it: ${kicked.said}`);
    console.log('eval schedule: asked now');
  }
  return 0;
}

if (import.meta.main) process.exit(main(process.argv.slice(2)));
