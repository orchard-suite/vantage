/** A block the page editor has no shape for (VAN-3046): drawn as its page draws it, with a press that opens its Markdown. */
import { useMemo, useState } from 'react';
import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react';
import { renderDoc } from '../../../render/src/doc.ts';
import type { PageEditing } from '../../../viewer/src/page-edit.ts';
import { Icon } from '../kit/icon.tsx';

/** A figure's view, when the block is one view's picture alone. */
const FIGURE = /^!\[([^\]]*)\]\(view:([^)\s]+)\)$/;

function Drawn({ source, page }: { readonly source: string; readonly page: PageEditing }) {
  const figure = FIGURE.exec(source.trim());
  const pic = figure ? page.picture(figure[2]!.split(/[#/]/)[0]!) : undefined;
  const html = useMemo(() => (pic ? pic.svg : renderDoc(page.view, source, page.file).html), [pic, source, page]);
  if (pic)
    return (
      <figure className="v-figure">
        <div className="v-figure-pic" dangerouslySetInnerHTML={{ __html: html }} />
        <figcaption>
          <span>{figure![1] || pic.title}</span>
        </figcaption>
      </figure>
    );
  // What draws nothing here, such as a page's questions, shows its Markdown.
  return /<(table|img|video|section|div|p|pre|ul|ol)\b/.test(html) && !html.includes('v-fig"') ? <div dangerouslySetInnerHTML={{ __html: html }} /> : <pre>{source}</pre>;
}

export function KeptBlock({ node, updateAttributes, deleteNode, extension, selected }: NodeViewProps) {
  const page = (extension.options as { page: PageEditing }).page;
  const source = String(node.attrs['source']);
  const [text, setText] = useState<string>();
  const done = (): void => {
    if (text !== undefined) {
      if (text.trim()) updateAttributes({ source: text.replace(/^\n+|\s+$/g, '') });
      else deleteNode();
    }
    setText(undefined);
  };
  return (
    <NodeViewWrapper className={`pe-kept${selected ? ' on' : ''}`} contentEditable={false}>
      {text === undefined ? (
        <>
          <Drawn source={source} page={page} />
          <button type="button" className="btn sm pe-kept-act" onClick={() => setText(source)}>
            <Icon name="pencil" size={13} />
            Edit
          </button>
        </>
      ) : (
        <>
          <textarea
            className="pe-kept-text"
            aria-label="This block's Markdown"
            // The press that opened it asked for it.
            autoFocus
            rows={Math.min(24, text.split('\n').length + 1)}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Escape' && !(e.key === 'Enter' && (e.metaKey || e.ctrlKey))) return;
              e.preventDefault();
              e.stopPropagation();
              if (e.key === 'Escape') setText(undefined);
              else done();
            }}
            onBlur={(e) => {
              if (!(e.relatedTarget instanceof HTMLElement && e.relatedTarget.closest('.pe-kept-foot'))) done();
            }}
          />
          <div className="pe-kept-foot">
            <button type="button" className="btn sm" onClick={done}>
              Done
            </button>
          </div>
        </>
      )}
    </NodeViewWrapper>
  );
}
