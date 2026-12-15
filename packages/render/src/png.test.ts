import { expect, test } from 'bun:test';
import { PictureTooLargeError, PNG_PIXEL_BUDGET, renderPng } from './png.ts';

const square = (side: number): string => `<svg xmlns="http://www.w3.org/2000/svg" width="${side}" height="${side}"><rect width="${side}" height="${side}" fill="#36c"/></svg>`;

test('a picture past the pixel budget draws smaller, within the budget', () => {
  const small = renderPng(square(40), { scale: 2 });
  expect([small.width, small.height, small.scale]).toEqual([80, 80, 2]);
  const big = renderPng(square(4000), { scale: 2 });
  expect(big.wanted).toBe(2);
  expect(big.width * big.height).toBeLessThanOrEqual(PNG_PIXEL_BUDGET);
});

test('a picture too large to read even at the smallest scale is refused from its declared size, before drawing', () => {
  expect(() => renderPng(square(20_000), { scale: 2 })).toThrow(PictureTooLargeError);
});
