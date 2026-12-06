// upstream: t3code markdown.tables@67bcb9f534a8b47e70216b15a085c615296f94b3
/**
 * A table in an answer. One wider than the answer scrolls sideways on its
 * own, so the answer keeps its width. A button under it copies the table as
 * Markdown, as CSV, as HTML that pastes as a real table, in a form chat
 * apps take, or as a picture.
 */
import { useRef, type ComponentProps } from 'react';
import { useCopyToClipboard } from '../lib/use-copy.ts';
import { Button } from '../ui/button.tsx';
import { CheckIcon, CopyIcon } from '../ui/icons.tsx';
import { Menu, MenuItem, MenuPopup, MenuTrigger } from '../ui/menu.tsx';
import { ScrollArea } from '../ui/scroll-area.tsx';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { showAnchoredCopyErrorToast } from '../ui/toast-helpers.ts';
import { reportMarkdownActionFailure, type TableCopyFormat } from './action-failure.ts';
import { serializeTableElementToMarkdown } from './clipboard-serialize.ts';
import { serializeTableElementForChat, serializeTableElementToCsv, serializeTableElementToHtml } from './clipboard-tables.ts';

type TableTextFormat = Exclude<TableCopyFormat, 'png' | 'chat'>;

const TABLE_COPY_SERIALIZERS: Record<TableTextFormat, (table: Element) => string> = {
  markdown: serializeTableElementToMarkdown,
  csv: serializeTableElementToCsv,
  html: serializeTableElementToHtml,
};

/** How long the copy button shows its check. */
const COPIED_MS = 1200;

// Loaded on first use; the clipboard write still starts inside the click.
const renderTablePng = (table: HTMLTableElement) => import('./table-png.ts').then((module) => module.renderTablePng(table));

export function MarkdownTable({ children, ...props }: ComponentProps<'table'>) {
  const container = useRef<HTMLDivElement | null>(null);
  const copyButton = useRef<HTMLButtonElement>(null);
  const { copyToClipboard, copyPngToClipboard, copied } = useCopyToClipboard<TableCopyFormat>({
    copiedMs: COPIED_MS,
    onError: (cause, format) => {
      reportMarkdownActionFailure({ operation: 'copy-table', format }, cause);
      showAnchoredCopyErrorToast(copyButton, cause);
    },
  });
  const copyLabel = copied ? 'Copied' : 'Copy table';
  // A page not served over HTTPS has no clipboard that takes a picture.
  const canCopyPng = typeof ClipboardItem !== 'undefined' && typeof navigator.clipboard?.write === 'function';
  const table = () => container.current?.querySelector('table') ?? null;

  const copyText = (format: TableTextFormat) => {
    const element = table();
    if (!element) return;
    const text = TABLE_COPY_SERIALIZERS[format](element);
    // A plain field gets the markup; a mail, a document, or a wiki pastes a real table.
    copyToClipboard(text, format, format === 'html' ? { 'text/html': `<meta charset="utf-8">${text}` } : undefined, { requireHtml: format === 'html' });
  };

  const copyForChat = () => {
    const element = table();
    if (!element) return;
    const { text, html } = serializeTableElementForChat(element);
    copyToClipboard(text, 'chat', { 'text/html': html });
  };

  const copyPng = () => {
    const element = table();
    if (!element) return;
    copyPngToClipboard(() => renderTablePng(element), 'png');
  };

  return (
    <div ref={container} className="chat-markdown-table-container">
      <ScrollArea radius="none" chainVerticalScroll scrollFade className="w-full max-w-full">
        <table {...props}>{children}</table>
      </ScrollArea>
      <div className="mt-0.5 -mx-1 flex select-none items-center justify-end">
        <Menu>
          <SharedTooltipTrigger label={copyLabel} render={<MenuTrigger render={<Button type="button" variant="ghost-muted" size="icon-xs" aria-label={copyLabel} ref={copyButton} />} />}>
            {copied ? <CheckIcon className="size-3" /> : <CopyIcon className="size-3" />}
          </SharedTooltipTrigger>
          <MenuPopup align="end">
            <MenuItem onClick={() => copyText('markdown')}>Copy as Markdown</MenuItem>
            <MenuItem onClick={() => copyText('csv')}>Copy as CSV</MenuItem>
            <MenuItem onClick={() => copyText('html')}>Copy as HTML</MenuItem>
            <MenuItem onClick={copyForChat}>Copy for chat apps</MenuItem>
            {canCopyPng ? <MenuItem onClick={copyPng}>Copy as PNG</MenuItem> : null}
          </MenuPopup>
        </Menu>
      </div>
    </div>
  );
}
