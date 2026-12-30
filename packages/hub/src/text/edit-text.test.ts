/** One edit on a text with a header: the shapes agents send that have one meaning are taken, and a guess between two is refused. */
import { expect, test } from 'bun:test';
import { headerEdit, markdownEdit } from './edit-text.ts';
import { withFields } from './item-text.ts';
import { KEPT_RECORD } from './record-text.ts';

const TEXT = `---
title: Orders go through a queue
status: accepted
revision:
  why: Orders wait for stock.
said:
  - "Orders go through a queue."
words:
  - "Orders go through a queue."
labels:
  size: M
---

## Context

Orders wait for stock. The page
  is slow.

## Decision

Orders go through a queue.
`;

test('a header field is set, added to, or removed by its path, a map added where none is stays a map, and a section is set whole', () => {
  const marked = headerEdit(headerEdit(TEXT, 'add', 'touches', { 'SHOP-1': 'holds' }), 'set', 'labels.size', 'S');
  expect(marked).toContain('touches:\n  SHOP-1: holds\n---\n');
  expect(marked).toContain('  size: S\n');
  expect(headerEdit(TEXT, 'add', 'said', 'Stock first.')).toContain('  - "Orders go through a queue."\n  - Stock first.\nwords:');
  expect(headerEdit(TEXT, 'remove', 'labels.size', undefined)).not.toContain('size');
  expect(headerEdit(TEXT, 'set', 'decision', 'Orders go straight in.')).toEndWith('## Decision\n\nOrders go straight in.\n');
  expect(headerEdit(TEXT, 'set', 'context', 'Stock is slow.')).toContain('## Context\n\nStock is slow.\n\n## Decision');
});

test('old text means the place its writer may change, then a quote; two such places are refused, and a wrapped line still matches', () => {
  const edit = (old: string, to: string): string => markdownEdit(TEXT, { address: 'SHOP-1', old, new: to }, undefined, 'SHOP-1', '', KEPT_RECORD);
  expect(edit('Orders wait for stock.', 'Orders wait.')).toContain('  why: Orders wait for stock.');
  expect(edit('Orders go through a queue.', 'Orders skip it.')).toEndWith('## Decision\n\nOrders skip it.\n');
  expect(edit('  - "Orders go through a queue."', '  - "Yes."')).toContain('said:\n  - "Yes."\nwords:\n  - "Orders go');
  expect(edit('for stock. The page is slow.', 'for stock.')).toContain('Orders wait for stock.\n\n## Decision');
  expect(() => edit('Orders', 'Carts')).toThrow('old is in SHOP-1 3 times');
});

test('an item sent with no fields, or no opening line, keeps the fields it has and never loses its body', () => {
  const now = '---\nitem: SW-1\ntitle: Prices load fast\n---\n\nOld.\n';
  expect(withFields('New body.\n', now)).toBe('---\nitem: SW-1\ntitle: Prices load fast\n---\n\nNew body.\n');
  expect(withFields('title: Prices load fast\n---\nNew.\n')).toBe('---\ntitle: Prices load fast\n---\nNew.\n');
  expect(withFields('# Prices load: fast\nNew.\n')).toBe('---\ntitle: "Prices load: fast"\n---\nNew.\n');
});
