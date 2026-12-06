/**
 * Every bundle the build makes for a browser is a plain script: built the
 * way the build script builds it, it holds nothing only a server has. A
 * value import that reaches a file reader leaves `import.meta` in the
 * script, and a browser refuses the whole file.
 */
import { describe, expect, test } from 'bun:test';
import pkg from '../package.json' with { type: 'json' };

const entries = [...pkg.scripts.build.matchAll(/bun build (\S+) --outfile (\S+)/g)].map((m) => ({ entry: m[1]!, out: m[2]! }));

describe('the browser bundles', () => {
  test('the build script names them', () => {
    expect(entries.map((e) => e.out)).toContain('dist/roadmap.js');
  });

  for (const { entry, out } of entries) {
    test(`${out} holds no server-only code`, () => {
      // Its own process, as the build runs it: a test process's module mocks would reach a build made inside it.
      const built = Bun.spawnSync(['bun', 'build', entry, '--target', 'browser', '--format', 'iife'], { cwd: new URL('..', import.meta.url).pathname });
      expect(built.exitCode).toBe(0);
      const text = built.stdout.toString();
      expect(text).not.toContain('import.meta');
      expect(text).not.toContain('readFileSync');
    }, 60_000);
  }
});
