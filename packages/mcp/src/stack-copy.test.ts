import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { writeInto } from './stack-copy.ts';

const dir = mkdtempSync(join(tmpdir(), 'stack-into-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

test("writing the stack into user memory never loses the person's own lines, and replaces only its own block", () => {
  const file = join(dir, 'CLAUDE.md');
  writeFileSync(file, '# Mine\n\nKeep this.\n');
  writeInto(file, 'https://hub.example.com', 'Layer one.');
  writeFileSync(file, `${readFileSync(file, 'utf8')}\nAdded after.\n`);
  writeInto(file, 'https://hub.example.com', 'Layer two.');
  const text = readFileSync(file, 'utf8');
  expect(text).toStartWith('# Mine\n\nKeep this.\n\nAdded after.\n\n<!-- vantage stack from https://hub.example.com');
  expect(text).toContain('Layer two.');
  expect(text).not.toContain('Layer one.');
  // Another hub's block is its own.
  writeInto(file, 'https://other.example.org', 'Elsewhere.');
  writeInto(file, 'https://hub.example.com', '');
  expect(readFileSync(file, 'utf8')).toBe('# Mine\n\nKeep this.\n\nAdded after.\n\n<!-- vantage stack from https://other.example.org: written by the Vantage plugin at each session start; edit it in the hub -->\nElsewhere.\n<!-- end of the vantage stack from https://other.example.org -->\n');
});
