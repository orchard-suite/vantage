import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { MOVE, fileBytes, projects, rng, skewed, tickets, type Plan } from './tickets.ts';

const SMALL: Plan = { ...MOVE, live: { projects: 4, tickets: 2_000 }, archived: { projects: 6, tickets: 1_200 }, comments: 6_400, fileBytes: 2 * 1024 ** 3 };

describe('jira-scale tickets', () => {
  test('the plan comes out as asked: tickets exactly, comments and file bytes near their totals', () => {
    const all = projects(SMALL).flatMap((p) => [...tickets(SMALL, p)]);
    expect(all.length).toBe(3_200);
    const comments = all.reduce((n, t) => n + t.comments.length, 0);
    expect(Math.abs(comments - SMALL.comments) / SMALL.comments).toBeLessThan(0.1);
    const bytes = all.reduce((n, t) => n + t.files.reduce((m, f) => m + f.size, 0), 0);
    expect(Math.abs(bytes - SMALL.fileBytes) / SMALL.fileBytes).toBeLessThan(0.2);
    expect(new Set(all.map((t) => t.key)).size).toBe(all.length);
  });

  test('the same seed writes the same tickets, and links name tickets of the same project read before', () => {
    const p = projects(SMALL)[0]!;
    const a = [...tickets(SMALL, p)];
    expect([...tickets(SMALL, p)]).toEqual(a);
    const seen = new Set<string>();
    for (const t of a) {
      for (const l of t.links) expect(seen.has(l.key)).toBe(true);
      seen.add(t.key);
    }
  });

  test('project sizes are skewed and sum to the total; every file has bytes of its own', () => {
    const s = skewed(51_000, 40);
    expect(s.reduce((a, b) => a + b, 0)).toBe(51_000);
    expect(s[0]!).toBeGreaterThan(s[39]! * 10);
    const pool = new Uint8Array(1 << 20).map(() => Math.floor(rng(1)() * 256));
    const f = { id: 'X-1-a1', name: 'a.png', size: 300_000, contentType: 'image/png', seed: 1 };
    const g = { ...f, id: 'X-1-a2', seed: 2 };
    const hash = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');
    expect(fileBytes(f, pool).length).toBe(300_000);
    expect(hash(fileBytes(f, pool))).not.toBe(hash(fileBytes(g, pool)));
  });
});
