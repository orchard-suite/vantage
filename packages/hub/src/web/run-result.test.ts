import { describe, expect, test } from 'bun:test';
import type { Round } from '../tracking/item-runs.ts';
import { runResult } from './run-result.ts';

const ITEM = 'CR-4';
const API = `/api/v1/items/${ITEM}`;
const FILES = [
  { id: 'f-1', name: 'definition.md', contentType: 'text/markdown', size: 10 },
  { id: 'f-2', name: 'summary.html', contentType: 'text/html', size: 10 },
  { id: 'f-3', name: 'notes.zip', contentType: 'application/zip', size: 10 },
];
const round = (end: Round['end']): Round => ({ run: 'g-1', runtime: 'graft', agent: 'brief-writer', stage: 'work', lane: null, round: 2, trigger: 'person', at: '2026-12-01T15:00:00Z', position: 1, steps: [], earlier: 0, end, acted: null });
const keys = new Map([['CR-2', { url: 'https://hub.example.com/w/shop/work/CR-2', title: 'Pick a cache' }]]);

describe("a round's result", () => {
  test('names every proof: a file by its name, a link by its address, a key as a link, and words as they are', () => {
    const r = runResult(round({ outcome: 'done', at: '2026-12-01T15:05:00Z', evidence: [{ line: 'Defined', proof: ['f-1', 'https://forge.example.com/shop/commit/abc', 'CR-2', 'the person\'s yes'] }, { line: 'Shown', proof: [] }] }), FILES, keys, ITEM)!;
    const [first, second] = r.lines;
    expect(first!.proofs[0]!.html).toBe(`<a class="link" href="${API}/files/f-1/view" target="_blank" rel="noopener">definition.md</a>`);
    expect(first!.proofs[1]!.html).toBe('<a class="link" href="https://forge.example.com/shop/commit/abc">forge.example.com/shop/commit/abc</a>');
    expect(first!.proofs[2]!.html).toContain('href="https://hub.example.com/w/shop/work/CR-2"');
    expect(first!.proofs[3]!.html).toBe("the person's yes");
    expect(second!.proofs).toEqual([]);
  });

  test('renders its summary as formatted text and lists only the files no line cites, apart from its summary page', () => {
    const r = runResult(round({ outcome: 'done', at: '2026-12-01T15:05:00Z', summary: 'A **sandbox** is a short-lived machine.', evidence: [{ line: 'Defined', proof: ['f-1'] }], files: ['f-1', 'f-2', 'f-3', 'f-gone'], report: 'f-2' }), FILES, keys, ITEM)!;
    expect(r.summary?.html).toContain('<strong>sandbox</strong>');
    expect(r.report).toBe(`${API}/files/f-2/view`);
    expect(r.files).toEqual([{ name: 'notes.zip', href: `${API}/files/f-3` }]);
  });

  test('is nothing while the round runs', () => {
    expect(runResult(round(null), FILES, keys, ITEM)).toBeNull();
  });
});
