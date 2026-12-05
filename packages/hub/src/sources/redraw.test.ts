import { expect, test } from 'bun:test';
import { emptyObserved, mergeObserved, type Batch } from '@vantage/connectors';
import type { BindDetail } from '../documents/model.ts';
import { movedBy, redraws } from './redraw.ts';

const at = (day: number): string => `2026-10-${String(day).padStart(2, '0')}T10:00:00Z`;
const batch = (day: number, entities: Batch['entities']): Batch => ({ source: 'k8s', observed: at(day), entities, relations: [] });
const ns = { id: 'ns:app', type: 'ns', name: 'app', facts: {} };
const web = { id: 'wl:app/web', type: 'wl', name: 'web', parent: 'ns:app', facts: { replicas: 2 } };
const db = { id: 'wl:db', type: 'wl', name: 'db', facts: { replicas: 1 } };

/** One run after another, and what the second moved. */
function run(first: Batch, second: Batch) {
  const before = mergeObserved(emptyObserved(), first).model;
  const after = mergeObserved(before, second);
  return movedBy('k8s', before, after.model, after.changes, new Date(second.observed), 7);
}

const binds = (keys: string[], more: Partial<BindDetail> = {}): BindDetail => ({ keys, observes: [], decks: [], ...more });

test('a run that moved nothing redraws no document, save a deck that reads the source', () => {
  const moved = run(batch(1, [ns, web, db]), batch(2, [ns, web, db]));
  expect(moved.any).toBe(false);
  expect(redraws(binds(['k8s:wl:db']), 'k8s', moved)).toBe(false);
  expect(redraws(binds([], { observes: ['k8s'] }), 'k8s', moved)).toBe(false);
  expect(redraws(binds([], { decks: ['k8s'] }), 'k8s', moved)).toBe(true);
});

test('a changed fact redraws only the documents that bind its box', () => {
  const moved = run(batch(1, [ns, web, db]), batch(2, [ns, { ...web, facts: { replicas: 3 } }, db]));
  expect([...moved.keys]).toEqual(['k8s:wl:app/web']);
  expect(redraws(binds(['k8s:wl:app/web']), 'k8s', moved)).toBe(true);
  expect(redraws(binds(['k8s:wl:db']), 'k8s', moved)).toBe(false);
  // An observe block draws the whole source; a document not yet read redraws on any change.
  expect(redraws(binds([], { observes: ['k8s'] }), 'k8s', moved)).toBe(true);
  expect(redraws(null, 'k8s', moved)).toBe(true);
});

test('a child that appears moves the box that holds it, whose drift lists it', () => {
  const moved = run(batch(1, [ns, db]), batch(2, [ns, web, db]));
  expect(redraws(binds(['k8s:ns:app']), 'k8s', moved)).toBe(true);
  expect(redraws(binds(['k8s:wl:db']), 'k8s', moved)).toBe(false);
});

test('a box seen again after it went stale draws fresh again', () => {
  const moved = run(batch(1, [ns, web, db]), batch(20, [db]));
  expect(moved.keys.has('k8s:wl:db')).toBe(true);
  expect(redraws(binds(['k8s:wl:db']), 'k8s', moved)).toBe(true);
});
