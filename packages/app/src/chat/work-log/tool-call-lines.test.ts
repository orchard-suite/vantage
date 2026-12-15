// upstream: t3code timeline.work@6628e205ec27a2f2b179def12fdceba4525dd5e3
import { describe, expect, test } from 'bun:test';
import { prettyJsonText } from './tool-call-lines.ts';

describe('pretty JSON output', () => {

  test('keeps JSON whose printing would drop a key, change a number, or move a key', () => {
    for (const raw of ['{"a":1,"a":2}', '{"n":12345678901234567890}', '{"b":1,"0":2}']) expect(prettyJsonText(raw)).toBe(raw);
    expect(prettyJsonText('Finished.')).toBe('Finished.');
  });
});
