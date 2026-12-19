/**
 * `vantage theme t3`: Vantage's look as a T3 Code theme, built from the
 * tokens. It prints the theme file, writes it with --out, or publishes it
 * to this machine's T3 Code and switches to it with --install.
 */
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { T3_THEME_ID, t3Theme } from '@vantage/render';

export const THEME_HELP = `  theme t3        Vantage's look as a T3 Code theme, light and dark, from the tokens. Prints the theme file;
                  --out <file> writes it; --install publishes it to this machine's T3 Code as "${T3_THEME_ID}" and switches to it
                  (runs t3 theme set; --t3 <path> names the t3 command when it is not on the PATH).`;

/** Runs the command and answers its exit code. */
export function themeCommand(positional: readonly string[], flags: Readonly<Record<string, string | boolean>>): number {
  if (positional[0] !== 't3') {
    console.error('theme names the app the look is for: vantage theme t3');
    return 1;
  }
  const file = `${JSON.stringify(t3Theme(), null, 2)}\n`;
  if (typeof flags['out'] === 'string') {
    writeFileSync(flags['out'], file);
    console.log(flags['out']);
  }
  if (flags['install'] === true) {
    const dir = mkdtempSync(join(tmpdir(), 'vantage-t3-'));
    const path = join(dir, `${T3_THEME_ID}.json`);
    try {
      writeFileSync(path, file);
      const t3 = typeof flags['t3'] === 'string' ? flags['t3'] : 't3';
      const run = spawnSync(t3, ['theme', 'set', path, '--id', T3_THEME_ID], { stdio: 'inherit' });
      if (run.error) {
        console.error(`could not run ${t3}: ${run.error.message}. Name it with --t3 <path>.`);
        return 1;
      }
      return run.status ?? 1;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  if (flags['out'] === undefined) process.stdout.write(file);
  return 0;
}
