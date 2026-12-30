import { describe, expect, test } from 'bun:test';
import { leadOf, plainText, splitDecision } from './lead.ts';

describe('a record lead', () => {
  test('is the first sentence of the decision, with its Markdown gone', () => {
    expect(leadOf('**Agent first.** Every tool is shaped for the agent that pays for it.\n\n- More')).toBe('Agent first.');
    expect(leadOf('Orders are kept in [the ledger](https://example.com/l) by `orders-api`. Nothing else writes them.')).toBe('Orders are kept in the ledger by orders-api.');
  });

  test('skips a table and reads the first prose paragraph', () => {
    expect(leadOf('| a | b |\n|---|---|\n\nThe shop sells three cuts.')).toBe('The shop sells three cuts.');
  });

  test('makes no lead of a sentence too long to quote, or one that only introduces a list', () => {
    expect(leadOf(`${'word '.repeat(80)}end.`)).toBe('');
    expect(splitDecision('Pick by these:\n\n- one\n- two')).toEqual({ lead: '', rest: 'Pick by these:\n\n- one\n- two' });
  });

  test('makes no lead of a sentence that only says where the record stands', () => {
    expect(leadOf('Proposed; it binds nothing until it is accepted.\n\nThe shop picks Go.')).toBe('The shop picks Go.');
    expect(leadOf('Proposed orders wait a day.')).toBe('Proposed orders wait a day.');
  });

  test('after a line that only introduces a list, the next sentence that stands alone leads', () => {
    expect(splitDecision('### Criteria\n\nPick by these:\n\n- one\n\nThe shop picks Go. It is boring.')).toEqual({ lead: 'The shop picks Go.', rest: '### Criteria\n\nPick by these:\n\n- one\n\nIt is boring.' });
  });

  test('the rest is the decision without its lead, its own Markdown kept', () => {
    expect(splitDecision('**Agent first.** Every tool is *shaped* for the agent.\n\n- More')).toEqual({ lead: 'Agent first.', rest: 'Every tool is *shaped* for the agent.\n\n- More' });
    expect(splitDecision('The shop sells three cuts.\n\nEach goes to a buyer.')).toEqual({ lead: 'The shop sells three cuts.', rest: 'Each goes to a buyer.' });
  });

  test('skips a heading and a bold line that stands alone', () => {
    expect(leadOf('### Selection\n\n**Criteria**\n\nThe shop picks a language agents maintain well.')).toBe('The shop picks a language agents maintain well.');
  });

  test('is empty for an empty decision', () => {
    expect(leadOf('')).toBe('');
  });

  test('plain text drops list markers and headings', () => {
    expect(plainText('## Why\n- one\n- two')).toBe('Why one two');
  });
});
