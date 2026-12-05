/**
 * Immutable artifact storage behind one interface. Keys are content
 * addressed (version hash plus artifact name), so a write never changes
 * an existing object and a read can carry long cache headers.
 */
export interface BlobStore {
  readonly driver: 'fs' | 'azure' | 'memory';
  put(key: string, data: Uint8Array, contentType: string): Promise<void>;
  /** Writes a stream without holding it whole, for files too large to buffer; answers the bytes written. A stream that errors leaves nothing at the key. */
  putStream(key: string, body: ReadableStream<Uint8Array>, contentType: string): Promise<number>;
  get(key: string): Promise<Uint8Array | undefined>;
  /** Reads an object as a stream with its size, for files too large to buffer. */
  getStream(key: string): Promise<{ readonly body: ReadableStream<Uint8Array>; readonly size: number } | undefined>;
  /** An object's size in bytes, or undefined when nothing is stored at the key. */
  size(key: string): Promise<number | undefined>;
  delete(key: string): Promise<void>;
  /** Keys under a prefix, for garbage collection. Whether one key is held is `size`, never a list. */
  list(prefix: string): Promise<string[]>;
  /** Reachability probe for /readyz. */
  ping(): Promise<void>;
}

/** How many objects one caller reads from the store at once. */
const READS_AT_ONCE = 16;

/**
 * Several objects, in the order of their keys, read a few at a time: forty
 * files wait on a few round trips to the store, not forty. A missing object
 * reads as undefined.
 */
export async function getMany(blob: Pick<BlobStore, 'get'>, keys: readonly string[]): Promise<(Uint8Array | undefined)[]> {
  const out: (Uint8Array | undefined)[] = new Array(keys.length);
  let next = 0;
  const reader = async (): Promise<void> => {
    for (let i = next++; i < keys.length; i = next++) out[i] = await blob.get(keys[i]!);
  };
  await Promise.all(Array.from({ length: Math.min(READS_AT_ONCE, keys.length) }, reader));
  return out;
}

/** Keys are hash-shaped path segments only; anything else is a bug upstream. */
export function assertKey(key: string): void {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]*(\/[a-zA-Z0-9._-]+)*$/.test(key) || key.includes('..')) throw new Error(`invalid blob key: ${key}`);
}

/** In-memory store for tests. */
export function memoryBlobStore(): BlobStore {
  const map = new Map<string, Uint8Array>();
  return {
    driver: 'memory',
    put: async (key, data) => {
      assertKey(key);
      map.set(key, data);
    },
    putStream: async (key, body) => {
      assertKey(key);
      const data = new Uint8Array(await new Response(body).arrayBuffer());
      map.set(key, data);
      return data.length;
    },
    get: async (key) => map.get(key),
    size: async (key) => map.get(key)?.length,
    getStream: async (key) => {
      const data = map.get(key);
      return data ? { body: new Blob([new Uint8Array(data)]).stream(), size: data.length } : undefined;
    },
    delete: async (key) => {
      map.delete(key);
    },
    list: async (prefix) => [...map.keys()].filter((k) => k.startsWith(prefix)),
    ping: async () => undefined,
  };
}

/** Thrown by a capped stream that ran past its limit. */
export class TooLarge extends Error {
  constructor(readonly max: number) {
    super(`more than ${max} bytes`);
  }
}

/**
 * The stream read a chunk at a time, each chunk handed to `each` before it
 * passes on; the stream errors when `each` throws. It pulls from the
 * source's reader rather than piping through a TransformStream: a live
 * request's body piped that way fails inside the hub.
 */
export function through(body: ReadableStream<Uint8Array>, each: (chunk: Uint8Array) => void): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  return new ReadableStream<Uint8Array>({
    async pull(out) {
      const r = await reader.read();
      if (r.done) return out.close();
      each(r.value);
      out.enqueue(r.value);
    },
    cancel: (reason) => reader.cancel(reason),
  });
}

/** The stream, erroring with TooLarge once it has passed `max` bytes, so a store writing it keeps nothing. */
export function capped(body: ReadableStream<Uint8Array>, max: number): ReadableStream<Uint8Array> {
  let seen = 0;
  return through(body, (chunk) => {
    seen += chunk.length;
    if (seen > max) throw new TooLarge(max);
  });
}
