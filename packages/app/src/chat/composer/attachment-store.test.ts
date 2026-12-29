import { describe, expect, test } from 'bun:test';
import { ATTACHMENTS_PER_MESSAGE } from '../../../../hub/src/sprout/contract.ts';
import { createAttachmentStore } from './attachment-store.ts';

const png = (name = 'shop.png', bytes = 4) => new File([new Uint8Array(bytes).fill(0x89)], name, { type: 'image/png' });
const sized = (name: string, type: string, size: number) => {
  const file = new File(['x'], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
};
const names = (store: ReturnType<typeof createAttachmentStore>, key = 'c1') => store.files(key).map((f) => f.file.name);
/** Resolves once a change to the store makes it so. */
const changed = (store: ReturnType<typeof createAttachmentStore>, so: () => boolean) =>
  new Promise<void>((done) => {
    const look = (): void => void (so() && done());
    store.subscribe(look);
    look();
  });

describe("a draft's files", () => {
  test('take pictures and files the model reads, and say why each other one was left out', () => {
    const store = createAttachmentStore();
    const result = store.add('c1', [png(), new File(['# Orders'], 'notes.md'), new File(['x'], 'layers.psd', { type: 'image/vnd.adobe.photoshop' }), new File(['x'], 'archive.zip', { type: 'application/zip' }), sized('huge.png', 'image/png', 6 * 1024 * 1024)]);
    expect(result.added).toBe(2);
    expect(result.refused).toEqual(['layers.psd: send PNG, JPEG, GIF, or WebP pictures.', 'archive.zip: send pictures, PDFs, or text files.', 'huge.png is larger than 5 MB.']);
    expect(store.files('c1').map((f) => [f.file.name, f.kind, f.file.type.split(';')[0]])).toEqual([
      ['shop.png', 'image', 'image/png'],
      ['notes.md', 'file', 'text/plain'],
    ]);
  });

  test('keep one of a file pasted twice, and never lose a different one alike in name, type, and size', async () => {
    const store = createAttachmentStore();
    store.add('c1', [png()]);
    store.add('c1', [png()]);
    const other = new File([new Uint8Array(4).fill(0x50)], 'shop.png', { type: 'image/png' });
    store.add('c1', [other]);
    await changed(store, () => store.files('c1').length < 3);
    expect(store.files('c1')).toHaveLength(2);
    expect(store.files('c1')[1]!.file).toBe(other);
  });

  test('keep a file pasted again once the first one was sent', async () => {
    const store = createAttachmentStore();
    store.add('c1', [png()]);
    store.add('c1', [png()]);
    const [, again] = store.take('c1');
    store.restore('c1', [again!]);
    // A repeat in another draft is dropped after this one was looked at.
    store.add('c2', [png(), png()]);
    await changed(store, () => store.files('c2').length < 2);
    expect(store.files('c1')).toHaveLength(1);
  });

  test(`hold at most ${ATTACHMENTS_PER_MESSAGE} for one message`, () => {
    const store = createAttachmentStore();
    const many = Array.from({ length: ATTACHMENTS_PER_MESSAGE + 2 }, (_, i) => png(`shot-${i}.png`));
    expect(store.add('c1', many).refused).toEqual([`A message takes at most ${ATTACHMENTS_PER_MESSAGE} files.`]);
    expect(store.files('c1')).toHaveLength(ATTACHMENTS_PER_MESSAGE);
  });

  test('are taken out for a send, come back ahead of any added since when it fails, and stay with their own draft', () => {
    const store = createAttachmentStore();
    store.add('c1', [png('first.png')]);
    store.add('c2', [png('other.png')]);
    const taken = store.take('c1');
    expect(names(store)).toEqual([]);
    store.add('c1', [png('later.png')]);
    store.restore('c1', taken);
    expect(names(store)).toEqual(['first.png', 'later.png']);
    store.remove('c1', store.files('c1')[0]!.id);
    expect(names(store)).toEqual(['later.png']);
    expect(names(store, 'c2')).toEqual(['other.png']);
  });

  test('swap a picture for the one drawn on it, in place, with a new preview', () => {
    const store = createAttachmentStore();
    store.add('c1', [png('first.png'), png('second.png')]);
    const [first] = store.files('c1');
    const drawn = png('first-marked.png');
    const src = store.replace('c1', first!.id, drawn);
    expect(names(store)).toEqual(['first-marked.png', 'second.png']);
    expect(store.files('c1')[0]).toMatchObject({ id: first!.id, file: drawn, preview: src });
    expect(store.replace('c1', 'file-none', drawn)).toBeNull();
  });
});
