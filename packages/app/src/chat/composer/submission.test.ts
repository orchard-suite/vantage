import { describe, expect, mock, test } from 'bun:test';
import { MESSAGE_MAX_CHARS } from '../../../../hub/src/sprout/contract.ts';
import { getComposerPromptLengthValidationMessage, isComposerSubmissionBlocked, submitComposerDraft } from './submission.ts';

describe('submitComposerDraft', () => {
  test('keeps an oversized draft editable and sends a corrected follow-up', () => {
    let draft = 'x'.repeat(MESSAGE_MAX_CHARS + 1);
    let validationMessage = null as string | null;
    const dispatchedDrafts: string[] = [];
    const preventDefault = mock(() => undefined);

    const submit = () => {
      const result = submitComposerDraft({
        prompt: draft,
        submissionTarget: 'turn',
        event: { preventDefault },
        locale: 'en-US',
        onSend: () => {
          dispatchedDrafts.push(draft);
        },
      });
      validationMessage = result.validationMessage;
    };

    submit();

    expect(dispatchedDrafts).toEqual([]);
    expect(draft).toHaveLength(MESSAGE_MAX_CHARS + 1);
    expect(validationMessage).toBe('Message is 1 character over the 20,000-character limit. Shorten or split it before sending.');
    expect(preventDefault).toHaveBeenCalledTimes(1);

    draft = 'Corrected prompt';
    submit();

    expect(dispatchedDrafts).toEqual(['Corrected prompt']);
    expect(validationMessage).toBeNull();
  });

  test('does not finish submission when the send boundary rejects the draft', () => {
    const preventDefault = mock(() => undefined);

    const result = submitComposerDraft({ prompt: 'Sendable raw draft', submissionTarget: 'turn', event: { preventDefault }, onSend: () => false });

    expect(result).toEqual({ validationMessage: null, didDispatch: false });
    expect(preventDefault).toHaveBeenCalledTimes(1);
  });

  test('counts the message as it is sent, without the space around it, and says how far over it is', () => {
    expect(getComposerPromptLengthValidationMessage(`  ${'x'.repeat(MESSAGE_MAX_CHARS)}\n`)).toBeNull();
    expect(getComposerPromptLengthValidationMessage('x'.repeat(MESSAGE_MAX_CHARS + 1200), 'en-US')).toBe('Message is 1,200 characters over the 20,000-character limit. Shorten or split it before sending.');
  });

  test('an answer to a question is never held to the message limit', () => {
    const sent: string[] = [];
    const result = submitComposerDraft({ prompt: 'x'.repeat(MESSAGE_MAX_CHARS + 1), submissionTarget: 'pending-user-input', event: undefined, onSend: () => void sent.push('answer') });
    expect([result.didDispatch, sent]).toEqual([true, ['answer']]);
  });
});

describe('isComposerSubmissionBlocked', () => {
  const sendBlocked = { sendDisabledReason: 'Messages loading', unavailable: false };

  test('lets a pending answer through while sends are blocked', () => {
    expect(isComposerSubmissionBlocked({ ...sendBlocked, submissionTarget: 'pending-user-input' })).toBe(false);
    expect(isComposerSubmissionBlocked({ ...sendBlocked, submissionTarget: 'turn' })).toBe(true);
    expect(isComposerSubmissionBlocked({ sendDisabledReason: null, unavailable: true, submissionTarget: 'pending-user-input' })).toBe(true);
  });
});
