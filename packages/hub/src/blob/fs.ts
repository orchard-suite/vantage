/** Blob store on a local directory; the home deployment and development. */
import { mkdir, open, readFile, readdir, rename, rm, stat, writeFile, access } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { dirname, join, relative } from 'node:path';
import { assertKey, type BlobStore } from './blob.ts';
import type { Logger } from '../log.ts';

/**
 * Writes a stream to a file a chunk at a time and answers its bytes. A
 * request's body handed whole to Bun.write never finishes on a live server,
 * so the chunks are read and written here.
 */
export async function writeChunks(path: string, body: ReadableStream<Uint8Array>): Promise<number> {
  const file = await open(path, 'w');
  let bytes = 0;
  const reader = body.getReader();
  try {
    for (let r = await reader.read(); !r.done; r = await reader.read()) {
      await file.write(r.value);
      bytes += r.value.length;
    }
  } finally {
    await file.close();
  }
  return bytes;
}

export function fsBlobStore(root: string, log: Logger): BlobStore {
  const pathOf = (key: string): string => {
    assertKey(key);
    return join(root, key);
  };
  log.info('blob.fs', { root });
  return {
    driver: 'fs',
    // Written beside the target and renamed over it: a reader sees the old
    // file or the new one, never a half-written one.
    put: async (key, data) => {
      const p = pathOf(key);
      await mkdir(dirname(p), { recursive: true });
      const tmp = `${p}.${randomUUID()}.tmp`;
      try {
        await writeFile(tmp, data);
        await rename(tmp, p);
      } catch (err) {
        await rm(tmp, { force: true });
        throw err;
      }
    },
    putStream: async (key, body) => {
      const p = pathOf(key);
      await mkdir(dirname(p), { recursive: true });
      const tmp = `${p}.${randomUUID()}.tmp`;
      try {
        const n = await writeChunks(tmp, body);
        await rename(tmp, p);
        return n;
      } catch (err) {
        await rm(tmp, { force: true });
        throw err;
      }
    },
    size: async (key) => {
      try {
        return (await stat(pathOf(key))).size;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
        throw err;
      }
    },
    getStream: async (key) => {
      const p = pathOf(key);
      try {
        const { size } = await stat(p);
        return { body: Bun.file(p).stream(), size };
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
        throw err;
      }
    },
    get: async (key) => {
      try {
        return new Uint8Array(await readFile(pathOf(key)));
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
        throw err;
      }
    },
    delete: async (key) => {
      await rm(pathOf(key), { force: true });
    },
    // The walk starts at the deepest directory the prefix names, so a narrow
    // prefix reads only its own subtree, never the whole store.
    list: async (prefix) => {
      const base = prefix.slice(0, prefix.lastIndexOf('/') + 1).replace(/\/$/, '');
      const out: string[] = [];
      const walk = async (dir: string): Promise<void> => {
        let entries: import('node:fs').Dirent[];
        try {
          entries = await readdir(dir, { withFileTypes: true });
        } catch {
          return;
        }
        for (const e of entries) {
          const full = join(dir, e.name);
          if (e.isDirectory()) await walk(full);
          else if (!e.name.endsWith('.tmp')) out.push(relative(root, full).split('\\').join('/'));
        }
      };
      await walk(base ? pathOf(base) : root);
      return out.filter((k) => k.startsWith(prefix));
    },
    ping: async () => {
      await mkdir(root, { recursive: true });
      await access(root);
    },
  };
}
