/**
 * The runner a hub needs on a person's machine: the oldest version of
 * `graft-runner` it runs conversations on, and what each platform's program
 * of that version must hash to. The hub names it where a machine asks
 * whether it is a host (`GET /api/v1/hosts`), and whoever holds the
 * machine's line brings an older runner up to it before it takes a
 * conversation (`scripts/listen.sh`, and `vantage host run`).
 * `scripts/runner-pin.ts` moves it.
 */
import pin from './runner.json';

export type Platform = 'darwin-arm64' | 'darwin-amd64' | 'linux-arm64' | 'linux-amd64';

export interface Runner {
  readonly version: string;
  readonly sha256: Readonly<Record<Platform, string>>;
}

export const RUNNER: Runner = pin;

export const runnerFile = (p: Platform): string => `graft-runner-${p}`;

/** Where the suite publishes a file of a runner's release. `scripts/listen.sh` names the same place. */
export const runnerUrl = (version: string, file: string): string => `https://github.com/orchard-suite/graft/releases/download/v${version}/${file}`;

const parts = (v: string): number[] | undefined => (/^\d+\.\d+\.\d+$/.test(v) ? v.split('.').map(Number) : undefined);

/** Whether a runner of version `has` is older than `needs`. One that names no release, such as a build of its own, is never older. */
export function olderRunner(has: string, needs: string): boolean {
  const [a, b] = [parts(has), parts(needs)];
  if (!a || !b) return false;
  const at = a.findIndex((n, i) => n !== b[i]);
  return at >= 0 && a[at]! < b[at]!;
}
