/** A body read whole, or undefined once it passes `max` bytes. */
export async function limitedBody(body: ReadableStream<Uint8Array> | null, max: number): Promise<Buffer | undefined> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const part of body ?? []) {
    size += part.byteLength;
    if (size > max) return undefined;
    parts.push(part);
  }
  return Buffer.concat(parts);
}
