import { describe, expect, test } from 'bun:test';
import { CORE, GROUPS, LAPTOP_CORE, READS } from '../../../../mcp/src/catalog.ts';
import type { WorkStatus } from './entry.ts';
import { hubToolAction, hubToolSentence } from './hub-tool-sentences.ts';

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

  test('a tool this file does not name still reads as a sentence', () => {
    expect(hubToolSentence('vantage_history', { address: 'shop/till' }, 'completed')).toBe('Read shop/till');
    expect(hubToolSentence('vantage_history', {}, 'inProgress')).toBe('Reading history');
    expect(hubToolSentence('vantage_decision_supersede', {}, 'completed')).toBe('Used decision supersede');
    expect(hubToolAction('vantage_decision_supersede')).toBe('edit');
  });
});

