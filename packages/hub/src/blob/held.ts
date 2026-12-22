/**
 * The store with the files it read or wrote last held in memory, up to a
 * number of bytes, for the keys whose object never changes once written:
 * a document's file is kept by the hash of its bytes, so a held copy is
 * always the stored one. A look at a slide just saved reads its files from
 * here, not from a shared disk that may take a second under load. A
 * deleted key is let go at once.
 */
import type { BlobStore } from './blob.ts';

export interface Holding {
  /** How many bytes are held at most; the least recently used go first. */
  readonly bytes: number;
  /** Whether a key's object never changes once written. */
  readonly holds: (key: string) => boolean;
}

export function heldBlob(blob: BlobStore, opts: Holding): BlobStore {
  const held = new Map<string, Uint8Array>();
  let total = 0;
  // One file never takes more than an eighth of what is held, so a large one cannot empty it.
  const largest = Math.floor(opts.bytes / 8);
  const drop = (key: string): void => {
    const was = held.get(key);
    if (!was) return;
    held.delete(key);
    total -= was.byteLength;
  };
  const hold = (key: string, data: Uint8Array): void => {
    if (!opts.holds(key) || data.byteLength > largest) return;
    drop(key);
    held.set(key, data);
    total += data.byteLength;
    for (const [k] of held) {
      if (total <= opts.bytes) break;
      drop(k);
    }
  };
  return {
    driver: blob.driver,
    async put(key, data, type) {
      await blob.put(key, data, type);
      hold(key, data);
    },
    putStream: (key, body, type) => blob.putStream(key, body, type),
    async get(key) {
      const was = held.get(key);
      if (was) {
        held.delete(key);
        held.set(key, was);
        return was;
      }
      const data = await blob.get(key);
      if (data) hold(key, data);
      return data;
    },
    getStream: (key) => blob.getStream(key),
    size: async (key) => held.get(key)?.byteLength ?? blob.size(key),
    async delete(key) {
      drop(key);
      await blob.delete(key);
    },
    list: (prefix) => blob.list(prefix),
    ping: () => blob.ping(),
  };
}
