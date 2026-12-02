import { describe, expect, test } from 'bun:test';
import { mediaType } from './media-type.ts';

describe("a file's media type", () => {
  test('a mail attachment\'s folded MIME header gives its bare type', () => {
    expect(mediaType('image/jpeg;\r\n\tname=image1.jpeg;\r\n\tx-apple-part-url=516F0000-AAAA')).toBe('image/jpeg');
  });

  test('parameters, case, and stray whitespace go', () => {
    expect(mediaType(' Text/Plain ; charset=UTF-8')).toBe('text/plain');
    expect(mediaType('application/vnd.openxmlformats-officedocument.wordprocessingml.document')).toBe('application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  });

  test('what is not a type/subtype falls back to octet-stream', () => {
    for (const raw of [undefined, '', 'jpeg', 'image/', '/png', 'image/jp eg/x', 'image/png\u0000x/y', 'image/(png)', '; name=a.png']) {
      expect(mediaType(raw)).toBe('application/octet-stream');
    }
  });
});
