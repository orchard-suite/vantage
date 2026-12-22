import { expect, test } from 'bun:test';
import { memoryBlobStore, type BlobStore } from './blob.ts';
import { heldBlob } from './held.ts';

/** A store that counts what reaches it. */
function counted(): { store: BlobStore; gets: string[] } {
  const inner = memoryBlobStore();
  const gets: string[] = [];
  return { store: { ...inner, get: (key) => (gets.push(key), inner.get(key)) }, gets };
}

const bytes = (n: number, fill = 1): Uint8Array => new Uint8Array(n).fill(fill);

test('a file just written or read is answered from memory; others, a deleted one, and the least recently used past the limit reach the store', async () => {
  const { store, gets } = counted();
  const blob = heldBlob(store, { bytes: 80, holds: (key) => key.startsWith('assets/') });
  await blob.put('assets/o/a', bytes(10), 'image/png');
  await blob.put('slides/x', bytes(10), 'image/png');
  expect([await blob.get('assets/o/a'), await blob.get('slides/x')]).toEqual([bytes(10), bytes(10)]);
  expect(gets).toEqual(['slides/x']);
  // One file larger than an eighth of the limit is never held.
  await blob.put('assets/o/big', bytes(11), 'image/png');
  await blob.get('assets/o/big');
  expect(gets).toEqual(['slides/x', 'assets/o/big']);
  // Past the limit, the file used longest ago goes first.
  for (const k of ['b', 'c', 'd', 'e', 'f', 'g', 'h']) await blob.put(`assets/o/${k}`, bytes(10), 'image/png');
  await blob.get('assets/o/a');
  await blob.put('assets/o/i', bytes(10), 'image/png');
  gets.length = 0;
  await blob.get('assets/o/a');
  await blob.get('assets/o/b');
  expect(gets).toEqual(['assets/o/b']);
  await blob.delete('assets/o/a');
  expect([await blob.get('assets/o/a'), await blob.size('assets/o/a')]).toEqual([undefined, undefined]);
});
