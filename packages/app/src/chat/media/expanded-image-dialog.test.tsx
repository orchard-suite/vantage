// upstream: t3code apps/web/src/components/chat/ExpandedImageDialog.browser.test.tsx@81067ae2c3be73c6986eb40c315527df1d700d67
import { withDom } from '../../testing/dom.ts';
import { afterAll, afterEach, beforeAll, describe, expect, mock, test } from 'bun:test';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { MARK_HALO, MARK_INK } from '../../../../render/src/tokens.ts';
import { page, settle } from '../testing/page.ts';
import { ExpandedImageDialog } from './expanded-image-dialog.tsx';
import type { ExpandedImagePreview } from './expanded-image.ts';

withDom();
afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
});

/** What the flattened picture was painted with: the test DOM has no canvas, so a recording one stands in. */
const painted: { fill: string; text: string }[] = [];
const strokes: string[] = [];
class RecordingContext {
  font = '';
  direction = 'ltr';
  textAlign = 'left';
  lineCap = 'round';
  lineJoin = 'round';
  lineWidth = 1;
  strokeStyle = '';
  fillStyle = '';
  drawImage(): void {}
  scale(): void {}
  measureText(text: string) {
    return { actualBoundingBoxLeft: 0, actualBoundingBoxRight: text.length * 10, actualBoundingBoxAscent: 14, actualBoundingBoxDescent: 4 };
  }
  strokeText(): void {}
  fillText(text: string): void {
    painted.push({ fill: this.fillStyle, text });
  }
  stroke(): void {
    strokes.push(this.strokeStyle);
  }
}
class RecordingCanvas {
  constructor(
    readonly width: number,
    readonly height: number,
  ) {}
  getContext() {
    return new RecordingContext();
  }
  async convertToBlob({ type }: { type: string }) {
    return new Blob(['png'], { type });
  }
}

const restore: (() => void)[] = [];
function stub<T extends object, K extends keyof T>(target: T, key: K, value: T[K]): void {
  const was = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, { configurable: true, writable: true, value });
  restore.push(() => (was ? Object.defineProperty(target, key, was) : delete target[key]));
}
beforeAll(() => {
  const g = globalThis as { OffscreenCanvas?: unknown; createImageBitmap?: unknown; Path2D?: unknown };
  stub(g, 'OffscreenCanvas', RecordingCanvas);
  stub(g, 'createImageBitmap', async () => ({ width: 64, height: 64, close: () => {} }));
  stub(g, 'Path2D', class {});
  const rect = (): DOMRect => ({ x: 0, y: 0, top: 0, left: 0, right: 64, bottom: 64, width: 64, height: 64, toJSON: () => ({}) });
  stub(Element.prototype, 'getBoundingClientRect', rect);
  stub(Element.prototype, 'setPointerCapture', () => {});
  stub(Element.prototype, 'hasPointerCapture', () => false);
});
afterAll(() => restore.splice(0).reverse().forEach((undo) => undo()));

/** The picture loads at 64 by 64, as the browser would say once it has its bytes. */
function loadPicture(): void {
  const image = document.querySelector<HTMLImageElement>('img');
  if (!image) throw new Error('no picture');
  Object.defineProperty(image, 'naturalWidth', { configurable: true, value: 64 });
  Object.defineProperty(image, 'naturalHeight', { configurable: true, value: 64 });
  fireEvent.load(image);
}

function editablePreview(save: (file: File) => Promise<{ src: string; file: File } | null>): ExpandedImagePreview {
  const file = new File(['png'], 'shot.png', { type: 'image/png' });
  return { images: [{ src: 'blob:shot', name: 'shot.png', mimeType: 'image/png', edit: { file, name: 'shot.png', mimeType: 'image/png', save } }], index: 0 };
}

const overlay = (): SVGSVGElement => page().getByRole('img', { name: 'Draw on shot.png' }) as unknown as SVGSVGElement;
const strokeCount = (): number => overlay().querySelectorAll(':scope > path').length;

function drag(from: { x: number; y: number }, to: { x: number; y: number }): void {
  const svg = overlay();
  fireEvent.pointerDown(svg, { button: 0, pointerId: 1, clientX: from.x, clientY: from.y });
  fireEvent.pointerMove(svg, { pointerId: 1, clientX: (from.x + to.x) / 2, clientY: to.y });
  fireEvent.pointerMove(svg, { pointerId: 1, clientX: to.x, clientY: to.y });
  fireEvent.pointerUp(svg, { pointerId: 1, clientX: to.x, clientY: to.y });
}

describe('ExpandedImageDialog', () => {
  test('Enter saves after using the canvas following a toolbar click', async () => {
    const save = mock(async (saved: File) => ({ src: 'blob:edited', file: saved }));
    render(<ExpandedImageDialog preview={editablePreview(save)} onClose={() => {}} />);
    await settle();
    loadPicture();
    fireEvent.click(page().getByRole('button', { name: 'Draw on image' }));
    await settle();

    for (const y of [12, 36]) {
      const before = strokeCount();
      drag({ x: 10, y }, { x: 40, y });
      expect(strokeCount()).toBe(before + 1);
    }

    const erase = page().getByRole('button', { name: 'Erase a stroke (E)' });
    fireEvent.click(erase);
    fireEvent.pointerDown(overlay(), { button: 0, pointerId: 2, clientX: 25, clientY: 36 });
    fireEvent.pointerUp(overlay(), { pointerId: 2, clientX: 25, clientY: 36 });
    expect(strokeCount()).toBe(1);
    const done = page().getByRole('button', { name: 'Done' });
    expect(document.activeElement).toBe(done);

    await act(async () => void fireEvent.keyDown(document.body, { key: 'Enter' }));
    await settle();
    expect(save).toHaveBeenCalledTimes(1);
    expect(page().queryByRole('button', { name: 'Done' })).toBeNull();
    expect(document.activeElement).toBe(page().getByRole('button', { name: 'Draw on image' }));
  });

  test('picking a color swatch while typing a text label recolors the preview and saved image', async () => {
    painted.length = 0;
    const save = mock(async (saved: File) => ({ src: 'blob:edited', file: saved }));
    render(<ExpandedImageDialog preview={editablePreview(save)} onClose={() => {}} />);
    await settle();
    loadPicture();
    fireEvent.click(page().getByRole('button', { name: 'Draw on image' }));
    await settle();
    fireEvent.click(page().getByRole('button', { name: 'Add a text label (T)' }));
    fireEvent.pointerDown(overlay(), { button: 0, pointerId: 1, clientX: 20, clientY: 20 });

    const input = page().getByRole('textbox', { name: 'Text label' });
    fireEvent.change(input, { target: { value: 'Bug' } });
    fireEvent.click(page().getByRole('radio', { name: 'Red' }));
    fireEvent.change(input, { target: { value: 'Bug here' } });
    const label = overlay().querySelector('text');
    expect(label?.textContent).toBe('Bug here');
    expect(label?.getAttribute('fill')).toBe(MARK_INK.red);
    expect(label?.getAttribute('stroke')).toBe(MARK_HALO.dark);

    await act(async () => void fireEvent.click(page().getByRole('button', { name: 'Done' })));
    await settle();
    expect(save).toHaveBeenCalledTimes(1);
    expect(painted).toEqual([{ fill: MARK_INK.red, text: 'Bug here' }]);
  });

  test('the arrows step through the pictures beside it, and say which one is shown', async () => {
    const preview: ExpandedImagePreview = { images: [{ src: 'blob:a', name: 'first.png' }, { src: 'blob:b', name: 'second.png' }], index: 1 };
    render(<ExpandedImageDialog preview={preview} onClose={() => {}} />);
    await settle();
    expect(page().getByText('second.png (2/2)')).not.toBeNull();
    fireEvent.click(page().getByRole('button', { name: 'Next media' }));
    expect(page().getByText('first.png (1/2)')).not.toBeNull();
    fireEvent.keyDown(page().getByRole('dialog'), { key: 'ArrowLeft' });
    expect(page().getByText('second.png (2/2)')).not.toBeNull();
  });

  test('a picture that will not load says so, and offers the address it came from', async () => {
    render(<ExpandedImageDialog preview={{ images: [{ src: 'https://example.com/a.png', name: 'a.png', originalUrl: 'https://example.com/a.png' }], index: 0 }} onClose={() => {}} />);
    await settle();
    fireEvent.error(document.querySelector('img')!);
    expect(page().getByRole('alert').textContent).toContain('This image could not be loaded.');
    expect(page().getByRole('link', { name: 'Open original' }).getAttribute('href')).toBe('https://example.com/a.png');
  });
});
