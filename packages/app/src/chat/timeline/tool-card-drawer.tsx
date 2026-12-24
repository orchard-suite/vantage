/**
 * Every row of one answer, in a drawer over the chat (ORC-0085): what it
 * asked, how many rows the product answered, and three ways to keep them
 * (an Excel file to download, the same file saved into the person's own
 * files, the rows as CSV to paste), over the grid that sorts and groups.
 * It covers the conversation it belongs to, never the page around it.
 */
import { use, useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { rowsPath } from '../../../../hub/src/sprout/paths.ts';
import { useCopy } from '../lib/use-copy.ts';
import { rowsCsv } from './tool-card-data.ts';
import { useSaveRows } from './tool-card-call.tsx';
import { Dataset } from './tool-card-grid.tsx';
import { ICON, ToolCardSharedCtx } from './tool-card-parts.tsx';
import { num, productOf, type CallRows, type CallView } from './tool-card.ts';

/** The drawer, drawn into `canvas`, the conversation's own frame. */
export function RowsDrawer({ v, canvas, onClose }: { readonly v: CallView & { readonly rows: CallRows }; readonly canvas: HTMLElement; readonly onClose: () => void }) {
  const { conversationId } = use(ToolCardSharedCtx);
  const { save, saving } = useSaveRows();
  const { copy, copied } = useCopy();
  const close = useRef<HTMLButtonElement | null>(null);
  const d = v.rows;
  const product = productOf(v.card);
  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    close.current?.focus();
    return () => opener?.focus();
  }, []);
  return createPortal(
    <>
      <div className="tc-drawer-back" aria-hidden onClick={onClose} />
      <div
        className="tc-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby={`tc-drawer-${v.entry.id}`}
        tabIndex={-1}
        onKeyDown={(e) => {
          // A column's menu closes on its own Escape; the drawer waits for the next.
          if (e.key === 'Escape' && !document.querySelector('.oui-pop')) {
            e.stopPropagation();
            onClose();
          }
        }}
      >
        <div className="tc-drh">
          <span className="tc-k">
            {ICON.rows}Rows of one answer · {v.card.label}
          </span>
          <h4 id={`tc-drawer-${v.entry.id}`}>{v.card.title ?? v.card.label}</h4>
          <button ref={close} type="button" className="tc-x" aria-label="Close" onClick={onClose}>
            {ICON.close}
          </button>
          <span className="tc-sub2">
            {num(d.rows.length)} {d.rows.length === 1 ? 'row' : 'rows'}
            {d.more ? `, and ${product} holds more` : ''}. Kept with this conversation as {product} answered them.
          </span>
        </div>
        <div className="tc-dra">
          {conversationId ? (
            <>
              <a className="tc-btn tc-pri" href={rowsPath(conversationId, [v.entry.id])} download data-full>
                {ICON.excel}Download as Excel
              </a>
              <button type="button" className="tc-btn" disabled={saving} onClick={() => void save([v.entry.id])}>
                {ICON.save}
                {saving ? 'Saving…' : 'Save to my files'}
              </button>
            </>
          ) : null}
          <button type="button" className="tc-btn tc-ic" aria-label={copied ? 'Copied' : 'Copy as CSV'} title={copied ? 'Copied' : 'Copy as CSV'} onClick={() => copy(rowsCsv(d))}>
            {ICON.copy}
          </button>
        </div>
        <div className="tc-drb">
          <Dataset v={v} inline={false} />
        </div>
      </div>
    </>,
    canvas,
  );
}
