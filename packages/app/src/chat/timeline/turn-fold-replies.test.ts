import { describe, expect, test } from 'bun:test';
import { looksLikeInterimNarration, selectRetainedTurnFoldAssistantIds, type TurnFoldReplyEntry } from './turn-fold-replies.ts';

describe('replies a folded turn keeps in view', () => {
  test('keeps the assistant context immediately before an answered question', () => {
    const entries: TurnFoldReplyEntry[] = [
      { kind: 'assistant', id: 'early', text: 'Checking the diagram.' },
      { kind: 'work' },
      { kind: 'assistant', id: 'context', text: 'The till is just the box on the right of the highlighted row.' },
      { kind: 'reasoning' },
      { kind: 'question-answer' },
      { kind: 'work' },
      { kind: 'assistant', id: 'final', text: 'The second pass is running.' },
    ];
    expect([...selectRetainedTurnFoldAssistantIds(entries)]).toEqual(['context']);
  });

  test('keeps no reply for a question that work came between', () => {
    const entries: TurnFoldReplyEntry[] = [{ kind: 'assistant', id: 'early', text: 'Checking the diagram.' }, { kind: 'work' }, { kind: 'question-answer' }, { kind: 'assistant', id: 'final', text: 'Done.' }];
    expect([...selectRetainedTurnFoldAssistantIds(entries)]).toEqual([]);
  });

  describe('a short sign-off after an answer', () => {
    const answer = {
      kind: 'assistant',
      id: 'answer',
      text: 'Moved the till, the counter, and the kitchen onto one row, plus the stock room since it no longer crosses a line, each with a note; the slip printer was already in place, and the context view is now redrawn with the new order.',
    } as const;
    const retained = (...entries: TurnFoldReplyEntry[]) => [...selectRetainedTurnFoldAssistantIds([...entries, { kind: 'assistant', id: 'final', text: 'Saved the shop.' }])];

    test('keeps the answer when only thinking or a short note separates them', () => {
      expect(retained(answer)).toEqual(['answer']);
      expect(retained(answer, { kind: 'reasoning' })).toEqual(['answer']);
      expect(retained(answer, { kind: 'assistant', id: 'note', text: 'The save is on.' })).toEqual(['answer']);
      expect(retained({ ...answer, text: `Let me know if you want changes. ${answer.text}` })).toEqual(['answer']);
      expect(retained({ ...answer, text: `Now I'm confident the layout is right. ${answer.text}` })).toEqual(['answer']);
      // A long structured reply is an answer even when it opens like a progress note.
      expect(retained({ ...answer, text: `I'm reviewing the diagram. Findings:\n\n- **Finding 1:** ${answer.text}\n- **Finding 2:** ${answer.text}` })).toEqual(['answer']);
    });

    test('folds what came before when work separates them, or it was only a progress note', () => {
      expect(retained(answer, { kind: 'work' })).toEqual([]);
      expect(retained({ kind: 'assistant', id: 'note', text: "I'm checking each view of the shop for a box that no longer has a line to it, one at a time, starting with the context view and then the two container views, and after that the deployment view and the page that explains how an order moves." })).toEqual([]);
    });

    test('keeps the answer before a sign-off that only housekeeping tools separate', () => {
      expect(retained(answer, { kind: 'work', toolName: 'mcp__t3-code__watch_pull_request' })).toEqual(['answer']);
      const tidy = { kind: 'work', toolName: 'TaskStop' } as const;
      expect(retained(answer, tidy, tidy, tidy, tidy)).toEqual(['answer']);
      expect(retained(answer, tidy, tidy, tidy, tidy, tidy)).toEqual([]);
      expect(retained(answer, { kind: 'work', toolName: 'mcp__vantage__vantage_patch' })).toEqual([]);
    });

    test('a last reply that is an answer itself keeps nothing else', () => {
      expect([...selectRetainedTurnFoldAssistantIds([answer, { kind: 'assistant', id: 'final', text: `${answer.text} ${answer.text}` }])]).toEqual([]);
    });
  });
});

test('a progress note opens in the first person, and an answer that opens with "let me" is not one', () => {
  expect(looksLikeInterimNarration('Let me check the views.')).toBe(true);
  expect(looksLikeInterimNarration("I'm reading the shop now.")).toBe(true);
  expect(looksLikeInterimNarration('Let me be clear: the till stays.')).toBe(false);
  expect(looksLikeInterimNarration('The till stays.')).toBe(false);
});
