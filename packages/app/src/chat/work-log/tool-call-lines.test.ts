// upstream: t3code timeline.work@7c6d78336c9655ac43953bbe0d82c0fa165269a2
import { describe, expect, test } from 'bun:test';
import { isJsonToolText, prettyJsonText, toolArgumentLanguage, toolCallLines } from './tool-call-lines.ts';

describe('isJsonToolText', () => {
  test.each([
    ['{"screenshot":{"mimeType":"image/png"}}', true],
    ['{"count":1}\n\nFinished.', false],
  ] as const)('classifies %j as JSON: %s', (text, expected) => {
    expect(isJsonToolText(text)).toBe(expected);
  });
});

test('highlights JSON scalars inline and keeps structured JSON in blocks', () => {
  const { args } = toolCallLines({
    args: { limit: 100, includeSubagents: true, dryRun: false, cursor: null, query: '100', label: '', options: { dryRun: false }, paths: ['README.md'] },
  });
  expect(args?.map((arg) => [arg.key, arg.text, arg.inlineJson, toolArgumentLanguage(arg)])).toEqual([
    ['limit', '100', true, 'json'],
    ['includeSubagents', 'true', true, 'json'],
    ['dryRun', 'false', true, 'json'],
    ['cursor', 'null', true, 'json'],
    ['query', '100', false, null],
    ['label', '""', false, null],
    ['options', '{"dryRun":false}', false, 'json'],
    ['paths', '["README.md"]', false, 'json'],
  ]);
});

describe('pretty JSON output', () => {
  test('prints JSON again with indents, and documents one per line as blocks', () => {
    expect(prettyJsonText('{"a":1}')).toBe('{\n  "a": 1\n}');
    expect(prettyJsonText('{"a":1}\n{"b":2}')).toBe('{\n  "a": 1\n}\n\n{\n  "b": 2\n}');
  });

  test('keeps JSON whose printing would drop a key, change a number, or move a key', () => {
    for (const raw of ['{"a":1,"a":2}', '{"n":12345678901234567890}', '{"b":1,"0":2}']) expect(prettyJsonText(raw)).toBe(raw);
    expect(prettyJsonText('Finished.')).toBe('Finished.');
  });
});
