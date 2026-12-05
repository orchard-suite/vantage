/**
 * Blob store on an Azure Blob container. AZURE_BLOB_URL is the container
 * URL; credentials come from the environment through DefaultAzureCredential
 * (workload identity, managed identity, or a developer login), or from a
 * SAS token already present in the URL.
 */
import { Readable } from 'node:stream';
import { ContainerClient } from '@azure/storage-blob';
import { assertKey, type BlobStore } from './blob.ts';
import type { Logger } from '../log.ts';

/**
 * A web stream's chunks, read as they are asked for, each as a Buffer over
 * the same bytes: the storage SDK's upload copies every chunk with
 * Buffer.copy, which a plain Uint8Array lacks.
 */
export async function* bufferChunks(body: ReadableStream<Uint8Array>): AsyncGenerator<Buffer> {
  const reader = body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    yield Buffer.isBuffer(value) ? value : Buffer.from(value.buffer, value.byteOffset, value.byteLength);
  }
}

/** A Node stream as a web stream, pulled one chunk at a time so a slow reader slows the download. */
function webStream(node: NodeJS.ReadableStream): ReadableStream<Uint8Array> {
  const it = node[Symbol.asyncIterator]();
  return new ReadableStream<Uint8Array>({
    async pull(c) {
      const { done, value } = await it.next();
      if (done) c.close();
      else c.enqueue(typeof value === 'string' ? new TextEncoder().encode(value) : new Uint8Array(value));
    },
  });
}

export async function azureBlobStore(containerUrl: string, log: Logger): Promise<BlobStore> {
  const hasSas = new URL(containerUrl).search.length > 1;
  let client: ContainerClient;
  if (hasSas) {
    client = new ContainerClient(containerUrl);
    log.info('blob.azure', { container: containerUrl.split('?')[0], credential: 'sas' });
  } else {
    const { DefaultAzureCredential } = await import('@azure/identity');
    client = new ContainerClient(containerUrl, new DefaultAzureCredential());
    log.info('blob.azure', { container: containerUrl, credential: 'default-azure-credential' });
  }
  return {
    driver: 'azure',
    put: async (key, data, contentType) => {
      assertKey(key);
      await client.getBlockBlobClient(key).uploadData(data, { blobHTTPHeaders: { blobContentType: contentType, blobCacheControl: 'public, max-age=31536000, immutable' } });
    },
    putStream: async (key, body, contentType) => {
      assertKey(key);
      const blob = client.getBlockBlobClient(key);
      // Sent in 8 MB blocks, four at a time; a stream that errors commits no block list, so nothing lands at the key.
      await blob.uploadStream(Readable.from(bufferChunks(body)), 8 * 1024 * 1024, 4, { blobHTTPHeaders: { blobContentType: contentType, blobCacheControl: 'public, max-age=31536000, immutable' } });
      return (await blob.getProperties()).contentLength ?? 0;
    },
    size: async (key) => {
      assertKey(key);
      const blob = client.getBlockBlobClient(key);
      if (!(await blob.exists())) return undefined;
      return (await blob.getProperties()).contentLength ?? 0;
    },
    getStream: async (key) => {
      assertKey(key);
      const blob = client.getBlockBlobClient(key);
      if (!(await blob.exists())) return undefined;
      const res = await blob.download();
      if (!res.readableStreamBody) return undefined;
      return { body: webStream(res.readableStreamBody), size: res.contentLength ?? 0 };
    },
    get: async (key) => {
      assertKey(key);
      const blob = client.getBlockBlobClient(key);
      if (!(await blob.exists())) return undefined;
      return new Uint8Array(await blob.downloadToBuffer());
    },
    delete: async (key) => {
      assertKey(key);
      await client.getBlockBlobClient(key).deleteIfExists();
    },
    list: async (prefix) => {
      const keys: string[] = [];
      for await (const item of client.listBlobsFlat({ prefix })) keys.push(item.name);
      return keys;
    },
    ping: async () => {
      await client.getProperties();
    },
  };
}
