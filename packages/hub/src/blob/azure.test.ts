import { expect, test } from 'bun:test';
import { bufferChunks } from './azure.ts';

test('an upload hands the storage SDK buffers, never plain byte arrays', async () => {
  const plain = new Uint8Array([0, 1, 2, 3, 4, 5]).subarray(2, 5);
  const body = new ReadableStream<Uint8Array>({ start(c) { c.enqueue(plain); c.close(); } });
  const got: Buffer[] = [];
  for await (const chunk of bufferChunks(body)) got.push(chunk);
  expect(got).toHaveLength(1);
  expect(Buffer.isBuffer(got[0])).toBe(true);
  expect([...got[0]!]).toEqual([2, 3, 4]);
  const into = Buffer.alloc(3);
  got[0]!.copy(into);
  expect([...into]).toEqual([2, 3, 4]);
});
