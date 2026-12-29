/**
 * Moves the runner a hub needs on its people's machines
 * (`packages/host/src/runner.json`) to a release of Graft: `bun
 * scripts/runner-pin.ts <version>`. It reads the sums the release publishes
 * beside its programs, and writes nothing unless every platform has one.
 * A change that leans on something only a newer runner does moves the pin
 * in the same landing; a new release alone never does.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { RUNNER, runnerFile, runnerUrl, type Platform } from '../packages/host/src/runner.ts';

const version = process.argv[2] ?? '';
if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('name the version: bun scripts/runner-pin.ts 22.28.0');
const res = await fetch(runnerUrl(version, 'SHA256SUMS'));
if (!res.ok) throw new Error(`Graft ${version} has no sums: ${res.status}`);
const sums = new Map((await res.text()).trim().split('\n').map((l) => l.trim().split(/\s+/).reverse() as [string, string]));
const sha256 = Object.fromEntries(
  (Object.keys(RUNNER.sha256) as Platform[]).map((p) => {
    const sum = sums.get(runnerFile(p));
    if (!sum || !/^[0-9a-f]{64}$/.test(sum)) throw new Error(`Graft ${version} has no runner for ${p}`);
    return [p, sum];
  }),
);
writeFileSync(join(import.meta.dir, '..', 'packages', 'host', 'src', 'runner.json'), `${JSON.stringify({ version, sha256 }, null, 2)}\n`);
console.log(`the hub needs runner ${version}`);
