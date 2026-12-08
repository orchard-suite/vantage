// upstream: t3code apps/web/src/components/chat/threadFind.test.ts@6242f8283bcbffb3e0535547093687cd05c75127
import { describe, expect, test } from 'bun:test';
import { formatThreadFindCount, nextThreadFindAnnouncement, stepThreadFindIndex, type ThreadFindAnnouncement } from './thread-find.ts';

type Step = Omit<ThreadFindAnnouncement, 'provisional'> & { readonly provisional?: boolean };

function replay(steps: readonly Step[]) {
  let current: ThreadFindAnnouncement | null = null;
  const spoken: string[] = [];
  for (const step of steps) {
    const next = nextThreadFindAnnouncement(current, { provisional: false, ...step });
    if (next.text !== (current?.text ?? '')) spoken.push(next.text);
    current = next;
  }
  return spoken;
}

describe('nextThreadFindAnnouncement', () => {
  test('speaks each settled search or step once and stays silent through streamed refreshes', () => {
    expect(
      replay([
        { navigationId: 1, text: 'Searching…', settled: true, provisional: true },
        { navigationId: 1, text: '1/…', settled: false },
        { navigationId: 1, text: '1/3', settled: true },
        { navigationId: 1, text: '1/…', settled: false },
        { navigationId: 1, text: '1/4', settled: true },
        { navigationId: 2, text: '1/4', settled: false },
        { navigationId: 2, text: '2/4', settled: true },
        { navigationId: 2, text: '2/5', settled: true },
      ]),
    ).toEqual(['Searching…', '1/3', '2/4']);
  });
});

describe('stepping and the count', () => {
  test('steps round both ways and reads one-based', () => {
    expect(stepThreadFindIndex(2, 3, 1)).toBe(0);
    expect(stepThreadFindIndex(0, 3, -1)).toBe(2);
    expect(stepThreadFindIndex(5, 0, 1)).toBe(0);
    expect(formatThreadFindCount(0, 0)).toBe('0/0');
    expect(formatThreadFindCount(9, 3)).toBe('3/3');
  });
});
