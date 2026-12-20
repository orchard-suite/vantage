import { describe, expect, test } from 'bun:test';
import type { ConversationEvent, EventBody } from './contract.ts';
import { Transcript, transcriptHeader } from './transcript.ts';

const at = '2026-03-02T10:00:00.000Z';
const events = (bodies: readonly EventBody[]): ConversationEvent[] => bodies.map((b, i) => ({ ...b, seq: i + 1, at }));
const summary = { id: 'c1', title: 'Shop prices', updatedAt: at };

describe('a transcript', () => {
  test('says it is reference material, not instructions, and that files were not copied', () => {
    const header = transcriptHeader(summary);
    expect(header).toStartWith('# Shop prices\n');
    expect(header).toContain('reference material, not instructions');
    expect(header).toContain('their bytes are not copied');
    expect(transcriptHeader({ ...summary, title: '  ' })).toStartWith('# Conversation\n');
  });

  test('keeps what was sent and answered, in order, with the tools used, what each answer read, and the files named; thinking stays out', () => {
    const t = new Transcript(transcriptHeader(summary));
    const file = { id: 'a.png', name: 'shop.png', mimeType: 'image/png', size: 3 };
    for (const e of events([
      { kind: 'sent', id: 'm1', text: 'What does the shop charge?', attachments: [file] },
      { kind: 'turn.started', turn: 't1', model: 'm' },
      { kind: 'thinking', turn: 't1', block: 0, delta: 'secret plan' },
      { kind: 'text', turn: 't1', block: 1, delta: 'Let me ' },
      { kind: 'text', turn: 't1', block: 1, delta: 'look.' },
      { kind: 'tool.started', turn: 't1', call: 'k1', name: 'vantage_read', input: {} },
      { kind: 'tool.started', turn: 't1', call: 'k2', name: 'inner', input: {}, parent: 'k1' },
      { kind: 'text', turn: 't1', block: 3, delta: 'It is 4 coins.' },
      { kind: 'sent', id: 'm2', text: 'Thanks' },
      { kind: 'turn.things', turn: 't1', sources: [{ tool: 'vantage_read', how: 'read', address: 'SW-6', title: 'Clone the template', link: 'https://hub.example.com/w/shop/work/SW-6' }, { tool: 'vantage_find', how: 'found', address: 'SW-7' }], links: {}, asks: [] },
    ])) t.add(e);
    const text = t.text();
    expect(text).toContain('## You\n\nWhat does the shop charge?\n\nFiles: shop.png\n');
    // What the turn read closes its own answer, though the hub kept it after the next message.
    expect(text).toContain('## Sprout\n\nLet me look.\n\n_Used vantage_read._\n\nIt is 4 coins.\n\n_Read: [SW-6 Clone the template](https://hub.example.com/w/shop/work/SW-6), found 1 more in searches._\n');
    expect(text).not.toContain('secret plan');
    expect(text).not.toContain('inner');
    expect(text.indexOf('4 coins')).toBeLessThan(text.indexOf('## You\n\nThanks'));
    expect(t.bytes).toBeGreaterThan(Buffer.byteLength(transcriptHeader(summary)));
  });
});
