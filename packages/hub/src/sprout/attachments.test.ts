import { describe, expect, test } from 'bun:test';
import { memoryBlobStore } from '../blob/blob.ts';
import { HttpError } from '../http.ts';
import { forgetAttachments, holdsAttachments, keepAttachment, servedAs } from './attachments.ts';
import { attachmentKind } from './contract.ts';
import { namedFile } from '../uploads.ts';

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PDF = new TextEncoder().encode('%PDF-1.4 a page');
const refused = async (p: Promise<unknown>): Promise<number | undefined> => p.then(() => undefined, (e: unknown) => (e instanceof HttpError ? e.status : undefined));

describe('the files a person sends Sprout', () => {
  test('are read as a picture, a PDF, or text, by type or by name when the browser gave none', () => {
    expect(attachmentKind('shop.png', 'image/png')).toBe('image');
    expect(attachmentKind('shop.webp', '')).toBe('image');
    expect(attachmentKind('plan.pdf', 'application/octet-stream')).toBe('pdf');
    expect(attachmentKind('notes.md', '')).toBe('text');
    expect(attachmentKind('orders.json', 'application/json')).toBe('text');
    expect(attachmentKind('main.tf', '')).toBe('text');
    expect(attachmentKind('layers.psd', 'image/vnd.adobe.photoshop')).toBeUndefined();
    expect(attachmentKind('photo.tiff', 'image/tiff')).toBeUndefined();
    expect(attachmentKind('archive.zip', 'application/zip')).toBeUndefined();
  });

  test('are kept once by their bytes, and refused when empty, too large, or not what their type says', async () => {
    const blob = memoryBlobStore();
    const one = await keepAttachment(blob, 'c1', 'shop.png', 'image/png', PNG);
    const again = await keepAttachment(blob, 'c1', 'shop-copy.png', 'image/png', PNG);
    expect(one.id).toBe(again.id);
    expect(one.id).toMatch(/^[0-9a-f]{64}\.png$/);
    expect(await blob.list('sprout/c1/')).toHaveLength(1);
    expect(servedAs(one.id)).toEqual({ type: 'image/png', kind: 'image' });
    expect(servedAs('../c2/x.png')).toBeUndefined();
    expect(await refused(keepAttachment(blob, 'c1', 'empty.txt', 'text/plain', new Uint8Array()))).toBe(400);
    expect(await refused(keepAttachment(blob, 'c1', 'big.png', 'image/png', new Uint8Array(5 * 1024 * 1024 + 1).fill(0x89)))).toBe(413);
    expect(await refused(keepAttachment(blob, 'c1', 'fake.pdf', 'application/pdf', PNG))).toBe(415);
    expect(await refused(keepAttachment(blob, 'c1', 'bytes.txt', 'text/plain', new Uint8Array([0xff, 0xfe, 0])))).toBe(415);
    const text = await keepAttachment(blob, 'c1', 'notes.md', 'text/markdown', new TextEncoder().encode('# Orders'));
    expect(text).toMatchObject({ name: 'notes.md', mimeType: 'text/plain' });
  });

  test('are held only by the conversation they were sent in, and go when it does', async () => {
    const blob = memoryBlobStore();
    const files = [await keepAttachment(blob, 'c1', 'shop.png', 'image/png', PNG), await keepAttachment(blob, 'c1', 'plan.pdf', 'application/pdf', PDF)];
    expect(await holdsAttachments(blob, 'c1', files)).toBe(true);
    expect(await holdsAttachments(blob, 'c2', files)).toBe(false);
    await forgetAttachments(blob, ['c1']);
    expect(await holdsAttachments(blob, 'c1', files)).toBe(false);
  });

  test('named as chat:<id> by a write, are read only from the conversation the write comes from', async () => {
    const blob = memoryBlobStore();
    const ctx = { blob, config: { PUBLIC_URL: 'https://hub.example.com', SESSION_SECRET: 's'.repeat(32) } } as unknown as Parameters<typeof namedFile>[0];
    const shot = await keepAttachment(blob, 'c1', 'shop.png', 'image/png', PNG);
    expect(await namedFile(ctx, { orgId: 'o', conversation: 'c1' }, 'shop.png', ` chat:${shot.id} `)).toEqual(PNG);
    expect(await refused(namedFile(ctx, { orgId: 'o', conversation: 'c2' }, 'shop.png', `chat:${shot.id}`))).toBe(400);
    expect(await refused(namedFile(ctx, { orgId: 'o' }, 'shop.png', `chat:${shot.id}`))).toBe(400);
    expect(await refused(namedFile(ctx, { orgId: 'o', conversation: 'c1' }, 'shop.png', 'chat:../c2/x.png'))).toBe(400);
    expect(await namedFile(ctx, { orgId: 'o', conversation: 'c1' }, 'shop.png', Buffer.from(PNG).toString('base64'))).toBeUndefined();
    // A JPEG in base64 begins with a slash, as a path does.
    expect(await namedFile(ctx, { orgId: 'o' }, 'shop.jpg', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]).toString('base64'))).toBeUndefined();
  });
});
