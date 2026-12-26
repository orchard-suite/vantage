/**
 * A pod starts only when the image's entry script knows the command its
 * chart template, or its dev manifest or task, gives it. A command one
 * names and the script does not is a pod that stops at once, and nothing
 * but a deploy shows it.
 * This reads the three places a command is named and holds them together.
 */
import { describe, expect, test } from 'bun:test';
import { Glob } from 'bun';
import { join } from 'node:path';

const ROOT = join(import.meta.dir, '..');
const read = (path: string): Promise<string> => Bun.file(join(ROOT, path)).text();

/** The commands the entry script passes on, by the program each goes to. */
async function entry(): Promise<{ hub: string[]; all: string[] }> {
  const script = await read('deploy/entrypoint.sh');
  const hub = /^\s*([a-z|]+)\) exec bun packages\/hub\/src\/main\.ts/m.exec(script)?.[1]?.split('|') ?? [];
  const cli = /^\s*([a-z|]+)\) exec bun packages\/cli\/src\/main\.ts/m.exec(script)?.[1]?.split('|') ?? [];
  return { hub, all: [...hub, ...cli] };
}

describe("the image's entry script", () => {
  test('knows every command the chart and dev start a pod with', async () => {
    const { all } = await entry();
    const unknown: string[] = [];
    const files = ['deploy/helm/vantage/templates/*.yaml', 'deploy/dev/hub/*.yaml', 'dev.yaml'].flatMap((g) => [...new Glob(g).scanSync(ROOT)]);
    expect(files).toContain('dev.yaml');
    for (const file of files) {
      for (const m of (await read(file)).matchAll(/^\s*args: \["([a-z]+)"/gm)) {
        if (!all.includes(m[1] ?? '')) unknown.push(`${file}: ${m[1]}`);
      }
    }
    expect(unknown).toEqual([]);
  });

  test('passes the hub only commands the hub runs', async () => {
    const { hub } = await entry();
    const main = await read('packages/hub/src/main.ts');
    expect(hub.length).toBeGreaterThan(0);
    expect(hub.filter((cmd) => !main.includes(`case '${cmd}':`))).toEqual([]);
  });
});
