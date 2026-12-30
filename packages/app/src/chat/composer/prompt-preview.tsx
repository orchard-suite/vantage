// upstream: t3code apps/web/src/components/chat/CollapsedComposerPromptPreview.tsx@81067ae2c3be73c6986eb40c315527df1d700d67
/**
 * The draft as the editor's chips, drawn inert: the folded row is one
 * button that opens the box, so its chips carry no links or focus stops.
 * Sprout's prompt holds text, hub mentions, quotes of its answers, and linked conversations; T3's
 * files, context references, and skills have no form here.
 */
import { MENTION_CHIP } from './editor/mention-chip.tsx';
import { QuoteChipFace } from '../quote/quote-chip.tsx';
import { ConversationChip } from '../markdown/conversation-link.tsx';
import { splitPromptIntoComposerSegments } from './mentions.ts';

export function CollapsedComposerPromptPreview({ prompt }: { readonly prompt: string }) {
  let offset = 0;
  return splitPromptIntoComposerSegments(prompt).map((segment) => {
    const key = offset;
    offset += segment.type === 'text' ? segment.text.length : segment.source.length;
    if (segment.type === 'text') return segment.text;
    if (segment.type === 'citation') return <QuoteChipFace key={key} quote={segment.quote} />;
    if (segment.type === 'chat') return <ConversationChip key={key} id={segment.id} label={segment.title || null} />;
    return (
      <span key={key} className={MENTION_CHIP} dir="ltr" data-slot="context-chip" data-composer-mention-chip="true">
        {`@${segment.address}`}
      </span>
    );
  });
}
