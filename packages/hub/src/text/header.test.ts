import { describe, expect, test } from 'bun:test';
import { parseHeader } from './header.ts';

describe('parseHeader', () => {
  test('a title with a colon is the whole line', () => {
    expect(parseHeader('title: Checkout: pay by card\nstatus: accepted')).toEqual({ title: 'Checkout: pay by card', status: 'accepted' });
  });

  test('a title with a # keeps it', () => {
    expect(parseHeader('title: Fix #12 in returns')).toEqual({ title: 'Fix #12 in returns' });
  });

  test('a quoted title is read as YAML', () => {
    expect(parseHeader('title: "Orders: the plan"')).toEqual({ title: 'Orders: the plan' });
  });

  test('only a field at the top is prose', () => {
    expect(parseHeader('labels:\n  title: Fix #12')).toEqual({ labels: { title: 'Fix' } });
  });
});
