import { describe, expect, test } from 'bun:test';
import { CORE, GROUPS, LAPTOP_CORE, READS } from '../../../../mcp/src/catalog.ts';
import type { WorkStatus } from './entry.ts';
import { hubThing, hubToolAction, hubToolSentence, hubToolTargets } from './hub-tool-sentences.ts';

const EVERY_TOOL = [...CORE, ...LAPTOP_CORE, ...Object.values(GROUPS).flatMap((group) => group.tools)];
const STATUSES: readonly WorkStatus[] = ['inProgress', 'completed', 'failed', 'stopped'];

describe('a hub tool call as a sentence', () => {
  test('every tool in the catalog reads as words, wherever it stands', () => {
    expect(EVERY_TOOL.length).toBeGreaterThan(40);
    for (const tool of EVERY_TOOL) {
      for (const status of STATUSES) {
        const sentence = hubToolSentence(tool, {}, status);
        expect(sentence).toMatch(/^[A-Z][a-z]+ \S/);
        expect(sentence).not.toMatch(/vantage_|_/);
      }
    }
  });

  test('a tool the catalog says only reads never counts as a change', () => {
    for (const tool of EVERY_TOOL) expect([tool, hubToolAction(tool) === 'edit']).toEqual([tool, !READS.has(tool)]);
  });

  test('the sentence names what the call names', () => {
    expect(hubToolSentence('vantage_read', { addresses: ['shop/till#lines'] }, 'inProgress')).toBe('Reading shop/till#lines');
    expect(hubToolSentence('vantage_read', { addresses: ['shop/till', 'shop/counter', 'SHOP-2001'] }, 'completed')).toBe('Read shop/till +2 more');
    expect(hubToolSentence('vantage_outline', {}, 'completed')).toBe('Outlined your workspaces');
    expect(hubToolSentence('vantage_outline', { address: 'shop' }, 'inProgress')).toBe('Outlining shop');
    expect(hubToolSentence('vantage_find', { query: 'till tax', in: 'shop' }, 'completed')).toBe('Searched till tax in shop');
    expect(hubToolSentence('vantage_find', { query: 'till tax' }, 'inProgress')).toBe('Searching till tax');
    expect(hubToolSentence('vantage_patch', { edits: [{ address: 'shop/till', old: 'a', new: 'b' }] }, 'completed')).toBe('Changed shop/till');
    expect(hubToolSentence('vantage_write', { writes: [{ address: 'shop/dock', text: 'x' }] }, 'inProgress')).toBe('Writing shop/dock');
    expect(hubToolSentence('vantage_item', { actions: [{ item: 'SHOPW-4', hold: 'me' }, { item: 'SHOPW-5', move: 'doing' }] }, 'completed')).toBe('Updated SHOPW-4 +1 more');
    expect(hubToolSentence('read_journal', {}, 'completed')).toBe('Read the journal');
  });

  test('a call that failed or was stopped says so', () => {
    expect(hubToolSentence('vantage_find', { query: 'till tax' }, 'failed')).toBe('Failed to search till tax');
    expect(hubToolSentence('vantage_patch', { edits: [{ address: 'shop/till' }] }, 'stopped')).toBe('Stopped changing shop/till');
  });

  test('a tool this file does not name still reads as a sentence', () => {
    expect(hubToolSentence('vantage_history', { address: 'shop/till' }, 'completed')).toBe('Read shop/till');
    expect(hubToolSentence('vantage_history', {}, 'inProgress')).toBe('Reading history');
    expect(hubToolSentence('vantage_decision_supersede', {}, 'completed')).toBe('Used decision supersede');
    expect(hubToolAction('vantage_decision_supersede')).toBe('edit');
  });
});

describe('the things a call names', () => {
  test('each thing once, in the order the call names them', () => {
    expect(hubToolTargets({ addresses: ['shop/till', 'shop/counter', 'shop/till'] })).toEqual(['shop/till', 'shop/counter']);
    expect(hubToolTargets({ address: 'shop', edits: [{ address: 'shop/till' }, { address: ' ' }, 'not a row'] })).toEqual(['shop', 'shop/till']);
    expect(hubToolTargets({ query: 'till' })).toEqual([]);
    expect(hubToolTargets('shop/till')).toEqual([]);
    expect(hubToolTargets(undefined)).toEqual([]);
  });

  test('a part of a thing is that thing', () => {
    expect(hubThing('shop/till#lines')).toBe('shop/till');
    expect(hubThing('SHOP-2001')).toBe('SHOP-2001');
  });
});
