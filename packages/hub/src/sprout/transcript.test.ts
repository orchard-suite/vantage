import { describe, expect, test } from 'bun:test';
import type { ConversationEvent, EventBody } from './contract.ts';
import type { Db } from '../db/db.ts';
import { recallBefore } from './hosted-recall.ts';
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
      { kind: 'turn.things', turn: 't1', sources: [{ how: 'read', app: 'vantage', name: 'Vantage', call: 'k1', at, address: 'SW-6', title: 'Clone the template', link: 'https://hub.example.com/w/shop/work/SW-6' }, { how: 'search', app: 'orrery', name: 'Orrery', call: 'k3', at, title: 'coffee', count: 2 }], links: {}, asks: [] },
    ])) t.add(e);
    const text = t.text();
    expect(text).toContain('## You\n\nWhat does the shop charge?\n\nFiles: shop.png\n');
    // What the turn read closes its own answer, though the hub kept it after the next message.
    expect(text).toContain('## Sprout\n\nLet me look.\n\n_Used vantage_read._\n\nIt is 4 coins.\n\n_Read: [SW-6 Clone the template](https://hub.example.com/w/shop/work/SW-6). Searched: "coffee" in Orrery (2 matches)._\n');
    expect(text).not.toContain('secret plan');
    expect(text).not.toContain('inner');
    expect(text.indexOf('4 coins')).toBeLessThan(text.indexOf('## You\n\nThanks'));
    expect(t.bytes).toBeGreaterThan(Buffer.byteLength(transcriptHeader(summary)));
  });

  test('held to a size, keeps the newest of what was said and says how much is left out', () => {
    const t = new Transcript('# H\n');
    for (const e of events([
      { kind: 'sent', id: 'm1', text: 'one '.repeat(50) },
      { kind: 'sent', id: 'm2', text: 'two' },
      { kind: 'sent', id: 'm3', text: 'three' },
    ])) t.add(e);
    const text = t.text(60);
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(60 + 40);
    expect(text).toContain('_1 earlier part is left out._');
    expect(text).toContain('## You\n\nthree');
    expect(text).not.toContain('one one');
  });
});

/** A database that holds one conversation's events. */
const holding = (bodies: readonly EventBody[]): Db => {
  const rows = bodies.map((body, i) => ({ seq: i + 1, at: new Date(at), body }));
  return { query: async (_text: string, params?: readonly unknown[]) => rows.filter((r) => r.seq > Number(params?.[1] ?? 0)).slice(0, Number(params?.[2] ?? rows.length)) } as unknown as Db;
};

describe('what a new session is told of its conversation', () => {
  const turn = (id: string, n: string, said: string): EventBody[] => [
    { kind: 'sent', id, text: said },
    { kind: 'turn.started', turn: n, model: 'm' },
    { kind: 'text', turn: n, block: 0, delta: `Answered ${said}` },
    { kind: 'turn.ended', turn: n, outcome: 'done', model: 'm', tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, costUsd: 0, ms: 1 },
  ];

  test('is what its person still sees, before the message it answers: what they went back past and what came before they began again stays out', async () => {
    const db = holding([
      { kind: 'about', about: { title: 'SW-6 Clone the template', text: 'The item.' } } as EventBody,
      ...turn('m1', 't1', 'Gone before.'),
      { kind: 'sent', id: 'm2', text: 'Began again.', fresh: true },
      { kind: 'text', turn: 't2', block: 0, delta: 'Kept.' },
      ...turn('m3', 't3', 'Gone back past.'),
      { kind: 'rewound', message: 'm3', point: 'p2' },
      { kind: 'sent', id: 'm4', text: 'The new message.' },
    ]);
    const past = (await recallBefore(db, 'c1', 'm4'))!;
    expect(past).toStartWith('[From the hub, not the person: this conversation began before the session you run in now');
    expect(past).toContain('## You\n\nBegan again.');
    expect(past).toContain('## Sprout\n\nKept.');
    for (const gone of ['Gone before.', 'SW-6', 'Gone back past.', 'The new message.']) expect(past).not.toContain(gone);
  });

  test('is told what the conversation was opened from, and is nothing where nothing was said or its message begins again', async () => {
    const about = { kind: 'about', about: { title: 'SW-6 Clone the template', text: 'The item.' } } as EventBody;
    expect(await recallBefore(holding([about, ...turn('m1', 't1', 'First.')]), 'c1', 'm2')).toContain('[Opened from SW-6 Clone the template]\n\nThe item.');
    expect(await recallBefore(holding([{ kind: 'sent', id: 'm1', text: 'First.' }]), 'c1', 'm1')).toBeUndefined();
    expect(await recallBefore(holding([...turn('m1', 't1', 'First.'), { kind: 'sent', id: 'm2', text: 'Anew.', fresh: true }]), 'c1', 'm2')).toBeUndefined();
    expect(await recallBefore(holding([...turn('m1', 't1', 'First.'), { kind: 'rewound', message: 'm1', point: null }]), 'c1', 'm2')).toBeUndefined();
  });
});
