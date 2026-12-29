/**
 * Brings this machine's `graft-runner` up to the version its hub needs, for
 * `vantage host run`. The listener the plugin sets up does the same in
 * shell (`renew` in `scripts/listen.sh`): a change to one is a change to
 * both. It only ever goes up, and it installs no runner where there is none.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { olderRunner, runnerFile, runnerUrl, type Platform, type Runner } from '@vantage/host';

const versionOf = (at: string): string => {
  try {
    return execFileSync(at, ['version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 10_000 }).trim();
  } catch {
    return '';
  }
};

const platform = (): string => `${process.platform}-${process.arch === 'x64' ? 'amd64' : process.arch}`;

/** What came of a look: whether the runner was replaced, or why it is behind still. */
export type Renewed = { readonly updated: boolean; readonly behind?: undefined } | { readonly updated: false; readonly behind: string };

/** Replaces the runner at `at` with the one the hub needs, when it is older: whole and checked, or not at all. */
export async function renewRunner(at: string, needs: Runner | undefined): Promise<Renewed> {
  const has = needs ? versionOf(at) : '';
  if (!needs || !olderRunner(has, needs.version)) return { updated: false };
  const behind = (why: string): Renewed => ({ updated: false, behind: `its runner is ${has} and the hub needs ${needs.version}; ${why}` });
  const sum = needs.sha256[platform() as Platform];
  if (!sum) return behind(`none is published for ${platform()}`);
  const real = realpathSync(at);
  const fresh = `${real}.new.${process.pid}`;
  try {
    const res = await fetch(runnerUrl(needs.version, runnerFile(platform() as Platform)), { signal: AbortSignal.timeout(300_000) });
    if (!res.ok) return behind('it could not be downloaded');
    const bytes = new Uint8Array(await res.arrayBuffer());
    if (createHash('sha256').update(bytes).digest('hex') !== sum) return behind('the download was not the runner the hub named');
    writeFileSync(fresh, bytes, { mode: 0o755 });
    if (versionOf(fresh) !== needs.version) return behind('the new one does not run here');
    renameSync(fresh, real);
    return { updated: true };
  } catch (err) {
    return behind((err as NodeJS.ErrnoException).code ? `${real} could not be replaced` : 'it could not be downloaded');
  } finally {
    rmSync(fresh, { force: true });
  }
}
