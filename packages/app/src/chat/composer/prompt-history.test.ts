import { describe, expect, test } from 'bun:test';
import { buildComposerPromptHistoryEntries, recallableComposerPrompt, stepComposerPromptHistory, type ComposerPromptHistoryPosition } from './prompt-history.ts';

const entries = buildComposerPromptHistoryEntries([
  { id: 'm1', text: 'first' },
  { id: 'm2', text: 'second' },
  { id: 'm3', text: 'third' },
]);

function backward(position: ComposerPromptHistoryPosition | null, currentPrompt: string) {
  return stepComposerPromptHistory({ direction: 'backward', entries, position, currentPrompt });
}

function forward(position: ComposerPromptHistoryPosition | null, currentPrompt: string) {
  return stepComposerPromptHistory({ direction: 'forward', entries, position, currentPrompt });
}

describe('recallableComposerPrompt', () => {
  test('gives the message back without the space around it', () => {
    expect(recallableComposerPrompt('  Look at this please\n    indented  code\n')).toBe('Look at this please\n    indented  code');
    expect(recallableComposerPrompt(' \n ')).toBe('');
  });
});

describe('buildComposerPromptHistoryEntries', () => {
  test('skips empty messages, and keeps one sent twice in a row once, at its newest id', () => {
    const typed = buildComposerPromptHistoryEntries([
      { id: 'm1', text: 'typed' },
      { id: 'm2', text: '   ' },
      { id: 'm3', text: 'again' },
      { id: 'm4', text: 'again ' },
    ]);
    expect(typed).toEqual([
      { id: 'm1', prompt: 'typed' },
      { id: 'm4', prompt: 'again' },
    ]);
  });
});

describe('stepComposerPromptHistory', () => {
  test('walks back from the newest entry', () => {
    const first = backward(null, '');
    expect(first).toMatchObject({ position: { entryId: 'm3', recalled: 'third' }, prompt: 'third' });
    expect(backward(first!.position, 'third')?.prompt).toBe('second');
  });

  test('walks forward and empties the composer past the newest entry', () => {
    const newer = forward({ entryId: 'm2', recalled: 'second' }, 'second');
    expect(newer?.prompt).toBe('third');
    expect(forward(newer!.position, 'third')).toEqual({ position: null, prompt: '' });
  });

  test('treats an edited recall as a fresh draft', () => {
    const position: ComposerPromptHistoryPosition = { entryId: 'm3', recalled: 'third' };
    expect(backward(position, 'third edited')).toBeNull();
    expect(forward(position, 'third edited')).toBeNull();
    expect(backward(position, '')?.position).toEqual({ entryId: 'm3', recalled: 'third' });
  });

  test('finds its place by the text when the entry it stood on is gone', () => {
    expect(backward({ entryId: 'gone', recalled: 'second' }, 'second')?.prompt).toBe('first');
    expect(backward({ entryId: 'm1', recalled: 'first' }, 'first')).toBeNull();
  });
});
