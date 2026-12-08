// upstream: t3code apps/web/src/components/chat/assistantCitationCommentDismissal.ts@81067ae2c3be73c6986eb40c315527df1d700d67
/** What closing a quote's comment editor does with what was typed in it. */
import { QUOTE_MAX_COMMENT_LENGTH } from '../../../../hub/src/sprout/quotes.ts';

type QuoteCommentDismissal = { kind: 'commit'; comment: string } | { kind: 'close' } | { kind: 'keep-open' };

export function resolveQuoteCommentDismissal({ reason, draft, savedComment }: { reason: string; draft: string | null; savedComment: string | undefined }): QuoteCommentDismissal {
  if (reason === 'escape-key' || draft === null) return { kind: 'close' };
  if (draft.trim() === (savedComment ?? '').trim()) return { kind: 'close' };
  if (draft.length > QUOTE_MAX_COMMENT_LENGTH) return { kind: 'keep-open' };
  return { kind: 'commit', comment: draft };
}
