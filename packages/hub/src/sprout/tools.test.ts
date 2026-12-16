/** What Sprout is told of its outside tools (VAN-5051 point 5): each product it holds, by its template, and nothing of one it does not. */
import { describe, expect, test } from 'bun:test';
import type { LiveOpen } from '../live/session.ts';
import { outsideNote } from './tools.ts';

const open = (ids: readonly string[]): LiveOpen => ({ id: 'live_1', person: 'ada@example.com', secret: 'x'.repeat(16), gate: 'https://runtime-gate.example.com/', grant: true, tools: ids.map((id) => ({ id, tier: 'person' })), hubTools: [], skipped: [], hubWaits: [] });

describe("Sprout's outside tools", () => {
  test('say nothing of a product the session does not hold', () => {
    expect(outsideNote({ open: open(['mail.read']) })).not.toContain('orrery');
    expect(outsideNote(undefined)).toBeUndefined();
  });
});
