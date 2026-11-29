import { describe, expect, test } from 'bun:test';
import { linkSvgText } from './keys-svg.ts';
import { renderPng } from './png.ts';

const links = { get: (k: string) => (k === 'SW-12' ? { url: 'https://hub.example.com/w/shop/work/SW-12' } : undefined) };

describe('keys in a picture', () => {
  test('a key in a text that resolves becomes a link around the same letters; one that does not stays plain', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg"><title>SW-12</title><text x="1" y="9"><tspan>Cache SW-12 and SW-13</tspan></text></svg>';
    const out = linkSvgText(svg, links);
    expect(out).toContain('<tspan>Cache <a class="v-key" href="https://hub.example.com/w/shop/work/SW-12">SW-12</a> and SW-13</tspan>');
    expect(out).toContain('<title>SW-12</title>');
    expect(linkSvgText(out, links)).toBe(out);
  });

  test('a linked text draws the same pixels', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="30"><rect width="160" height="30" fill="#fff"/><text x="4" y="20" font-size="14" fill="#000">See SW-12 now</text></svg>';
    expect(Buffer.compare(Buffer.from(renderPng(linkSvgText(svg, links), { scale: 1 }).bytes), Buffer.from(renderPng(svg, { scale: 1 }).bytes))).toBe(0);
  });
});
