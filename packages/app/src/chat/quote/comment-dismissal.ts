// upstream: t3code apps/web/src/components/chat/assistantCitationCommentDismissal.ts@dc31290b8dd3e173eb221723c46d6f9b8328d9f1
/** What closing a quote's comment editor does with what was typed in it. */
import { QUOTE_MAX_COMMENT_LENGTH } from '../../../../hub/src/sprout/quotes.ts';

type QuoteCommentDismissal = { kind: 'commit'; comment: string } | { kind: 'close' } | { kind: 'keep-open' };

/** Whether a comment draft differs from the saved comment; whitespace at either end does not count. */
export function quoteCommentChanged(draft: string, savedComment: string | undefined): boolean {
  return draft.trim() !== (savedComment ?? '').trim();
}

export function resolveQuoteCommentDismissal({ reason, draft, savedComment }: { reason: string; draft: string | null; savedComment: string | undefined }): QuoteCommentDismissal {
  if (reason === 'escape-key' || draft === null) return { kind: 'close' };
  if (!quoteCommentChanged(draft, savedComment)) return { kind: 'close' };
  if (draft.length > QUOTE_MAX_COMMENT_LENGTH) return { kind: 'keep-open' };
  return { kind: 'commit', comment: draft };
}
