import { expect, test } from 'bun:test';
import { repositoryOf, statusFacts } from './session-facts.ts';

test('a session reports its git place with no user or token from the origin (VAN-3080)', () => {
  // an origin reads as a host and path, with no user, token, or .git
  {
    expect(repositoryOf('git@github.com:example/shop.git')).toBe('github.com/example/shop');
    expect(repositoryOf('https://github.com/example/shop')).toBe('github.com/example/shop');
    expect(repositoryOf('https://user:secret@forge.example.com/team/shop.git\n')).toBe('forge.example.com/team/shop');
    expect(repositoryOf('')).toBeUndefined();
  }
  // a porcelain status gives the commit, the branch, and how many paths are not committed
  {
    const status = ['# branch.oid 0123456789abcdef', '# branch.head cache', '# branch.upstream origin/cache', '1 .M N... 100644 100644 100644 a b src/a.ts', '? notes.md', ''].join('\n');
    expect(statusFacts(status)).toEqual({ commit: '0123456789abcdef', branch: 'cache', uncommitted: 2 });
    expect(statusFacts('# branch.oid (initial)\n# branch.head (detached)\n')).toEqual({ uncommitted: 0 });
  }
});

