// upstream: t3code apps/web/src/components/chat/assistantCitationCommentDismissal.test.ts@81067ae2c3be73c6986eb40c315527df1d700d67
import { describe, expect, it } from 'bun:test';
import { QUOTE_MAX_COMMENT_LENGTH } from '../../../../hub/src/sprout/quotes.ts';
import { resolveQuoteCommentDismissal } from './comment-dismissal.ts';

describe('resolveQuoteCommentDismissal', () => {
  it('commits typed text when the popover is dismissed by clicking away', () => {
    expect(resolveQuoteCommentDismissal({ reason: 'outside-press', draft: 'needs a retry', savedComment: undefined })).toEqual({ kind: 'commit', comment: 'needs a retry' });
  });

  it('drops the draft on Escape, and closes when nothing changed', () => {
    expect(resolveQuoteCommentDismissal({ reason: 'escape-key', draft: 'needs a retry', savedComment: undefined })).toEqual({ kind: 'close' });
    expect(resolveQuoteCommentDismissal({ reason: 'outside-press', draft: ' same ', savedComment: 'same' })).toEqual({ kind: 'close' });
    expect(resolveQuoteCommentDismissal({ reason: 'outside-press', draft: null, savedComment: 'same' })).toEqual({ kind: 'close' });
  });

  it('stays open on a comment too long to keep', () => {
    expect(resolveQuoteCommentDismissal({ reason: 'outside-press', draft: 'x'.repeat(QUOTE_MAX_COMMENT_LENGTH + 1), savedComment: undefined })).toEqual({ kind: 'keep-open' });
  });
});
