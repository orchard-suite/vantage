// upstream: t3code apps/web/src/components/chat/ComposerCodeBlockNodeView.tsx@5860bfcc94085d5f1496f85ad251960f8606aa6e
// upstream: t3code composer.code-blocks@5860bfcc94085d5f1496f85ad251960f8606aa6e
/** A code block in the message box, framed as the transcript frames one, with its language picker in the header. */
import { NodeViewContent, NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { MarkdownCodeBlockFrame } from '../../markdown/code-block.tsx';
import { languageOfInfoString, withInfoStringLanguage } from '../code-languages.ts';
import { ComposerCodeBlockLanguagePicker } from './language-picker.tsx';

export function ComposerCodeBlockNodeView({ node, editor, getPos, updateAttributes }: NodeViewProps) {
  const info = typeof node.attrs['language'] === 'string' ? node.attrs['language'] : '';
  const language = languageOfInfoString(info);
  const changeLanguage = (next: string) => {
    updateAttributes({ language: withInfoStringLanguage(info, next) });
    const position = getPos();
    if (typeof position === 'number') editor.chain().focus(position + 1 + node.content.size).run();
  };
  return (
    <MarkdownCodeBlockFrame as={NodeViewWrapper} language={language || 'text'} fenceTitle={null} headerProps={{ contentEditable: false }} title={<ComposerCodeBlockLanguagePicker language={language} disabled={!editor.isEditable} onChange={changeLanguage} />}>
      <div className="chat-markdown-shiki">
        <pre className="max-w-full overflow-x-auto px-3 pt-1 pb-2">
          <NodeViewContent<'code'> as="code" className="block min-h-[1lh] whitespace-pre-wrap font-mono text-inherit [overflow-wrap:anywhere]" />
        </pre>
      </div>
    </MarkdownCodeBlockFrame>
  );
}
