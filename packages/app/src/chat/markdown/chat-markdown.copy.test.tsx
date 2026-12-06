// upstream: t3code apps/web/src/components/ChatMarkdown.browser.test.tsx@67bcb9f534a8b47e70216b15a085c615296f94b3
// The copy cases of upstream's answer test. Two kinds are left out: a
// person's own message, which is plain text here, and a table written as
// HTML, which an answer here shows as its text.
import { withDom } from '../../testing/dom.ts';
import { describe, expect, it } from 'bun:test';
import { render } from '@testing-library/react';
import { ChatMarkdown, type ChatMarkdownProps } from './chat-markdown.tsx';
import { serializeRenderedMarkdownFragment } from './clipboard-serialize.ts';
import { chatMarkdownClipboardPayload } from './clipboard.ts';

withDom();

const TEXT_NODE = 3;

const renderText = (text: string, props: Partial<ChatMarkdownProps> = {}) => render(<ChatMarkdown text={text} {...props} />);

function select(start: Node, startOffset: number, end: Node, endOffset: number): Selection {
  const range = document.createRange();
  range.setStart(start, startOffset);
  range.setEnd(end, endOffset);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
  return selection;
}

/** What a paste of the copied HTML reads back as. */
const pasted = (html: string): Document => new DOMParser().parseFromString(html, 'text/html');

describe('ChatMarkdown copy', () => {
  it('copies part of inline code without prose escapes', () => {
    const { container } = renderText('Read `items[0]*_x` and a*b*c.');
    const code = container.querySelector('p code')!.firstChild!;
    expect(chatMarkdownClipboardPayload(select(code, 0, code, 'items[0]*_'.length))?.text).toBe('items[0]*_');
  });

  it.each([
    { source: '10. First\n11. Second\n12. Third\n\nAfter.', from: 'Second', to: undefined, text: '11. Second\n12. Third\n\nAfter.' },
    { source: '1. Outer\n2. Next\n   1. Inner\n   2. Deeper\n\nAfter.', from: 'Deeper', to: undefined, text: '2. 2. Deeper\n\nAfter.' },
    { source: '1. Install\n2. Configure\n3. Deploy', from: 'Configure', to: 'Deploy', text: '2. Configure\n3. Deploy' },
    { source: '- Install\n- Configure\n- Deploy', from: 'Configure', to: 'Deploy', text: '- Configure\n- Deploy' },
  ])('copies $text with the markers its list shows', ({ source, from, to, text }) => {
    const { container } = renderText(source);
    const itemText = (shown: string): Node =>
      [...container.querySelectorAll('li')].flatMap((item) => [...item.childNodes]).find((node) => node.nodeType === TEXT_NODE && node.textContent === shown)!;
    const end = to ? itemText(to) : [...container.querySelectorAll('p')].at(-1)!.firstChild!;
    const payload = chatMarkdownClipboardPayload(select(itemText(from), 0, end, end.textContent!.length));
    expect(payload?.text).toBe(text);
    // Rich paste reads back as the same list.
    expect(serializeRenderedMarkdownFragment(pasted(payload!.html).body)).toBe(text);
  });

  const TABLE = '| Name | Role | Score |\n| :--- | :---: | ---: |\n| Ada | Engineer | 10 |\n| Bob | Designer | 20 |';

  it.each([
    { label: 'the full table', source: TABLE, from: 'Name', to: '20', skipTo: false, text: '| Name | Role | Score |\n| --- | :---: | ---: |\n| Ada | Engineer | 10 |\n| Bob | Designer | 20 |', cells: 9 },
    { label: 'cells in one row', source: TABLE, from: 'Ada', to: 'Engineer', skipTo: false, text: '| Ada | Engineer |\n| --- | :---: |', cells: 2 },
    { label: 'a row whose selection stops at the start of the next row', source: TABLE, from: 'Name', to: 'Ada', skipTo: true, text: '| Name | Role | Score |\n| --- | :---: | ---: |', cells: 3 },
    { label: 'one cell whose selection stops at the start of the next cell, as plain text', source: TABLE, from: 'Ada', to: 'Engineer', skipTo: true, text: 'Ada', cells: 0 },
    { label: 'an empty cell the selection ends in', source: '| Item | Note |\n| --- | --- |\n| Alpha |  |', from: 'Item', to: '', skipTo: false, text: '| Item | Note |\n| --- | --- |\n| Alpha |  |', cells: 4 },
    { label: 'cells from a middle column into the next row', source: TABLE, from: 'Engineer', to: '20', skipTo: false, text: '|  | Engineer | 10 |\n| --- | :---: | ---: |\n| Bob | Designer | 20 |', cells: 6 },
    {
      label: 'cells from a middle column into the paragraph after the table',
      source: '| Key | Pair | Note |\n| --- | --- | --- |\n| A1 | B1 | C1 |\n| A2 | B2 | C2 |\n\nAfter',
      from: 'B1',
      to: 'After',
      skipTo: false,
      text: '|  | B1 | C1 |\n| --- | --- | --- |\n| A2 | B2 | C2 |\n\nAfter',
      cells: 6,
    },
  ])('copies $label from a rendered table', ({ source, from, to, skipTo, text, cells }) => {
    const { container } = renderText(source);
    const cellNode = (shown: string): Node => {
      const cell = [...container.querySelectorAll('th, td, p')].find((each) => each.textContent === shown)!;
      return cell.firstChild ?? cell;
    };
    const end = cellNode(to);
    const payload = chatMarkdownClipboardPayload(select(cellNode(from), 0, end, skipTo ? 0 : end.textContent!.length));
    expect(payload?.text).toBe(text);
    const page = pasted(payload!.html);
    expect(serializeRenderedMarkdownFragment(page.body)).toBe(text);
    expect(page.querySelectorAll('table th, table td')).toHaveLength(cells);
  });
});

describe('ChatMarkdown copy of line breaks', () => {
  it('copies each line break once: first line, second line', () => {
    const { container } = renderText('first line\nsecond line', { lineBreaks: true });
    const range = document.createRange();
    range.selectNodeContents(container);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    expect(chatMarkdownClipboardPayload(selection)?.text).toBe('first line\nsecond line');
  });
});
