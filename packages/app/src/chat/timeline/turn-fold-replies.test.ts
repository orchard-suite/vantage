import { describe, expect, test } from 'bun:test';
import { selectRetainedTurnFoldAssistantIds, type TurnFoldReplyEntry } from './turn-fold-replies.ts';

const ANSWER = 'Accepting it costs about 3 days of work to move the refund screen, one more hop of about 40 ms on each refund, and an afternoon for the refunds team.\n\nOne writer means one place to fix a bad refund.';
const kept = (...entries: TurnFoldReplyEntry[]) => [...selectRetainedTurnFoldAssistantIds(entries)];

describe('replies a folded turn keeps in view', () => {
  test('an answer stays in view when work came after it, so a later step never buries it', () => {
    expect(kept({ kind: 'assistant', id: 'answer', text: ANSWER }, { kind: 'work', toolName: 'mcp__vantage__vantage_read' }, { kind: 'work' }, { kind: 'assistant', id: 'final', text: 'Linked the two records it names.' })).toContain('answer');
  });

  test('a progress line folds with the work after it', () => {
    expect(kept({ kind: 'assistant', id: 'note', text: "I'm reading the record and the two it cites." }, { kind: 'work' }, { kind: 'assistant', id: 'final', text: ANSWER })).not.toContain('note');
  });

  test('a reader who folds steps alone keeps every reply', () => {
    expect(selectRetainedTurnFoldAssistantIds([{ kind: 'assistant', id: 'note', text: "I'm reading the record." }, { kind: 'work' }, { kind: 'assistant', id: 'final', text: ANSWER }], 'steps')).toContain('note');
  });

  test('the reply before a question stays, even when it is short', () => {
    expect(kept({ kind: 'assistant', id: 'context', text: 'The till is the box on the right.' }, { kind: 'reasoning' }, { kind: 'question-answer' }, { kind: 'work' }, { kind: 'assistant', id: 'final', text: 'Done.' })).toContain('context');
  });
});
