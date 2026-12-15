import { expect, test } from 'bun:test';
import type { BundleView } from './bundle.ts';
import { resolveEntry, type TimelineEntry } from './recording.ts';

const view = (v: Partial<BundleView>): BundleView => ({ id: 'v', kind: 'relation', title: 'V', boxes: [], edges: [], width: 1, height: 1, svg: '', ...v }) as BundleView;

const tour = view({ id: 'tour', kind: 'walkthrough', steps: [{ title: 'A', highlight: ['a'] }, { title: 'B', highlight: ['b'], focus: 'c' }, { title: 'Words' }] });
const paths = view({
  paths: [
    { id: 'p', color: 'blue', steps: [{ from: 'a', to: 'b', badge: '1' }, { from: 'b', to: 'c', badge: '2' }] },
    { id: 'q', color: 'red', steps: [{ from: 'c', to: 'd', badge: '1' }] },
  ] as unknown as NonNullable<BundleView['paths']>,
});
const e = (at: number, path: number, step: number, boxes: string[]): TimelineEntry => ({ at, path, step, boxes });

test('a recorded step lands where its boxes are now, or is skipped when they vanished', () => {
  const drawn = new Set(['a', 'b', 'c', 'd']);
  expect(resolveEntry(e(0, 0, 1, ['b', 'c']), paths, drawn)).toEqual({ path: 0, step: 1 });
  // The steps were reordered since: the boxes find the step.
  expect(resolveEntry(e(0, 0, 0, ['c', 'd']), paths, drawn)).toEqual({ path: 1, step: 0 });
  // The step changed but one of its boxes is still drawn: keep the place.
  expect(resolveEntry(e(0, 0, 0, ['a', 'x']), paths, drawn)).toEqual({ path: 0, step: 0 });
  // Every box it lit is gone: skip it.
  expect(resolveEntry(e(0, 0, 0, ['x', 'y']), paths, drawn)).toBeUndefined();
  // The step itself is gone.
  expect(resolveEntry(e(0, 0, 5, ['a', 'b']), paths, drawn)).toEqual({ path: 0, step: 0 });
  expect(resolveEntry(e(0, 0, 5, ['x', 'y']), paths, drawn)).toBeUndefined();
  expect(resolveEntry(e(0, 1, -1, []), paths, drawn)).toEqual({ path: 1, step: -1 });
  expect(resolveEntry(e(0, 0, 2, []), tour, drawn)).toEqual({ path: 0, step: 2 });
});

