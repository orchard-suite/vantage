// upstream: t3code composer.context@d162d2b47b5fcc405cb5aea78ade8af5dca27faf
/**
 * A link to a conversation in the message box: its title as a chip the
 * caret steps over whole. The prompt keeps the link as it was written.
 */
import { Node } from '@tiptap/core';
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import { ConversationChip } from '../../markdown/conversation-link.tsx';
import { CHIP_NODE_SELECTION_CLASS_NAME } from './mention-chip.tsx';

export const CHAT_NODE = 'composer-chat';

const written = (value: unknown): string => (typeof value === 'string' ? value : '');

function ComposerChatNodeView({ node }: NodeViewProps) {
  return (
    <NodeViewWrapper as="span" className={CHIP_NODE_SELECTION_CLASS_NAME} contentEditable={false} spellCheck={false}>
      <ConversationChip id={written(node.attrs['id'])} label={written(node.attrs['title']) || null} />
    </NodeViewWrapper>
  );
}

export const ComposerChatExtension = Node.create({
  name: CHAT_NODE,
  group: 'inline',
  inline: true,
  atom: true,
  selectable: true,
  addAttributes() {
    return { id: { default: '' }, title: { default: '' }, source: { default: '' } };
  },
  parseHTML() {
    return [{ tag: 'span[data-composer-chat]' }];
  },
  renderHTML() {
    return ['span', { 'data-composer-chat': '' }];
  },
  addNodeView() {
    return ReactNodeViewRenderer(ComposerChatNodeView);
  },
});
