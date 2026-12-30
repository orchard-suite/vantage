// upstream: t3code apps/web/src/components/ComposerPromptEditorTiptap.tsx@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * A mention in the message box: the hub thing's address as a chip that
 * the caret steps over whole. The prompt keeps its `@address` source.
 */
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react';

/** What every chip in the box shares: it shows a selection over itself, and gives the line its height. */
export const CHIP_NODE_SELECTION_CLASS_NAME =
  "relative inline-flex min-w-0 max-w-full select-none items-baseline data-[composer-chip-selected]:after:pointer-events-none data-[composer-chip-selected]:after:absolute data-[composer-chip-selected]:after:inset-0 data-[composer-chip-selected]:after:rounded-s data-[composer-chip-selected]:after:bg-[Highlight] data-[composer-chip-selected]:after:opacity-30 data-[composer-chip-selected]:after:content-['']";

/** A mention's chip, in the box and in the folded box's one-line preview. */
export const MENTION_CHIP = 'chat-markdown-chip inline-block max-w-full truncate rounded-s border border-line bg-raise px-1.5 align-bottom font-mono text-s';

export function ComposerMentionNodeView({ node }: NodeViewProps) {
  const address = typeof node.attrs['address'] === 'string' ? node.attrs['address'] : '';
  return (
    <NodeViewWrapper as="span" className={CHIP_NODE_SELECTION_CLASS_NAME}>
      <span className={MENTION_CHIP} dir="ltr" contentEditable={false} spellCheck={false} data-composer-mention-chip="true" title={`Mentions ${address}`}>
        {`@${address}`}
      </span>
    </NodeViewWrapper>
  );
}
