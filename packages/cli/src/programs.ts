/** Where a program this machine runs for the hub is found. */
import { existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';

/** A program on the PATH, or at one of the places its installer puts it. */
export function findProgram(name: string, also: readonly (string | undefined)[], env: NodeJS.ProcessEnv): string | undefined {
  for (const dir of (env['PATH'] ?? '').split(delimiter)) if (dir && existsSync(join(dir, name))) return join(dir, name);
  return also.find((p): p is string => !!p && existsSync(p));
}
