// upstream: t3code apps/web/src/components/chat/CollapsedComposerPromptPreview.tsx@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * The draft as the editor's chips, drawn inert: the folded row is one
 * button that opens the box, so its chips carry no links or focus stops.
 * Sprout's prompt holds text and hub mentions; T3's quotes, files, context
 * references, and skills have no form here.
 */
import { MENTION_CHIP } from './editor/mention-chip.tsx';
import { splitPromptIntoComposerSegments } from './mentions.ts';

export function CollapsedComposerPromptPreview({ prompt }: { readonly prompt: string }) {
  let offset = 0;
  return splitPromptIntoComposerSegments(prompt).map((segment) => {
    const key = offset;
    offset += segment.type === 'text' ? segment.text.length : segment.source.length;
    if (segment.type === 'text') return segment.text;
    return (
      <span key={key} className={MENTION_CHIP} dir="ltr" data-slot="context-chip" data-composer-mention-chip="true">
        {`@${segment.address}`}
      </span>
    );
  });
}
