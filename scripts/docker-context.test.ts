import { describe, expect, test } from 'bun:test';
import { readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Every file a Dockerfile copies from the build context must survive
// .dockerignore, or the image build fails in the release run only.

const root = join(import.meta.dir, '..');

type Rule = { glob: InstanceType<typeof Bun.Glob>; keep: boolean };

const rules: Rule[] = readFileSync(join(root, '.dockerignore'), 'utf8')
  .split('\n')
  .map((line) => line.trim())
  .filter((line) => line && !line.startsWith('#'))
  .map((line) => ({ keep: line.startsWith('!'), glob: new Bun.Glob(line.replace(/^!/, '').replace(/\/$/, '')) }));

/** Docker's rule: the last pattern that matches the path or one of its folders wins. */
const ignored = (path: string): boolean => {
  const parts = path.split('/');
  const prefixes = parts.map((_, i) => parts.slice(0, i + 1).join('/'));
  let out = false;
  for (const rule of rules) if (prefixes.some((p) => rule.glob.match(p))) out = !rule.keep;
  return out;
};

const copied = (dockerfile: string): string[] =>
  readFileSync(join(root, dockerfile), 'utf8')
    .split('\n')
    .filter((line) => /^COPY\s/.test(line) && !line.includes('--from='))
    .flatMap((line) => line.trim().split(/\s+/).slice(1, -1))
    .filter((src) => statSync(join(root, src), { throwIfNoEntry: false })?.isFile());

describe('the docker build context', () => {
  for (const dockerfile of ['Dockerfile', 'Dockerfile.renderer'])
    test(`${dockerfile} copies only files the context keeps`, () => {
      const files = copied(dockerfile);
      expect(files.filter(ignored)).toEqual([]);
    });

  test('the matcher reads the ignore file the way docker does', () => {
    expect(ignored('skills/vantage-work/SKILL.md')).toBe(true);
    expect(ignored('README.md')).toBe(true);
    expect(ignored('docs/agent-guide.md')).toBe(false);
    expect(ignored('skills/orchestrate/SKILL.md')).toBe(false);
    expect(ignored('packages/hub/src/desk/cold-reader.md')).toBe(false);
    expect(ignored('guide/pages/look/plans.md')).toBe(false);
  });
});
