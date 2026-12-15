/**
 * `vantage listen`: the listener on this machine (ORC-1027) is the plugin's
 * own script, the same one every session sets up by itself. This runs it:
 * `--install` sets it up as a session does, `--once` beats once and says
 * what it resumed, and with no flag it listens. There is no off for the
 * person (ORC-0076); an admin turns it off on the hub.
 */
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

/** The plugin's listener script, in this checkout. */
const SCRIPT = resolve(import.meta.dir, '../../../scripts/listen.sh');

export function listen(mode: 'ensure' | 'once' | 'run'): number {
  return spawnSync('sh', [SCRIPT, mode], { stdio: 'inherit' }).status ?? 1;
}
