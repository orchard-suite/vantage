import { withDom } from '../../testing/dom.ts';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { fireEvent, render } from '@testing-library/react';
import { page, settle } from '../testing/page.ts';
import { ChatMarkdown } from './chat-markdown.tsx';

withDom();

const TABLE = '| Name | Role |\n| --- | --- |\n| Ada | Engineer |\n| Bob | Designer |';

class ClipboardItemStandIn {
  constructor(readonly data: Record<string, Blob | Promise<Blob>>) {}
}

interface Written {
  readonly items: Record<string, Blob | Promise<Blob>>[];
  readonly text: string[];
}

let before: { clipboard: PropertyDescriptor | undefined; item: unknown };
let written: Written;

/** A clipboard that takes text, and pictures and other forms when the page is served safely. */
function clipboard(secure: boolean): void {
  written = { items: [], text: [] };
  (globalThis as { ClipboardItem?: unknown }).ClipboardItem = secure ? ClipboardItemStandIn : undefined;
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      ...(secure ? { write: async (items: ClipboardItemStandIn[]) => void written.items.push(items[0]!.data) } : {}),
      writeText: async (text: string) => void written.text.push(text),
    },
  });
}

beforeEach(() => {
  before = { clipboard: Object.getOwnPropertyDescriptor(navigator, 'clipboard'), item: (globalThis as { ClipboardItem?: unknown }).ClipboardItem };
});
afterEach(() => {
  if (before.clipboard) Object.defineProperty(navigator, 'clipboard', before.clipboard);
  else delete (navigator as { clipboard?: unknown }).clipboard;
  (globalThis as { ClipboardItem?: unknown }).ClipboardItem = before.item;
});

const pick = async (name: string): Promise<void> => {
  fireEvent.click(page().getByRole('button', { name: 'Copy table' }));
  await settle();
  fireEvent.click(page().getByRole('menuitem', { name }));
  await settle();
};

describe('a table in an answer', () => {
  test('scrolls on its own, and offers every way to copy it', async () => {
    clipboard(true);
    const { container } = render(<ChatMarkdown text={TABLE} />);
    expect(container.querySelector('.chat-markdown-table-container [data-slot="scroll-area-viewport"] > table td')?.textContent).toBe('Ada');

    fireEvent.click(page().getByRole('button', { name: 'Copy table' }));
    await settle();
    expect(page().getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Copy as Markdown', 'Copy as CSV', 'Copy as HTML', 'Copy for chat apps', 'Copy as PNG']);
  });

  test('copies as Markdown in plain text', async () => {
    clipboard(true);
    render(<ChatMarkdown text={TABLE} />);

    await pick('Copy as Markdown');
    expect(written.text).toEqual(['| Name | Role |\n| --- | --- |\n| Ada | Engineer |\n| Bob | Designer |']);
    expect(page().getByRole('button', { name: 'Copied' })).toBeTruthy();
  });

  test('copies as CSV', async () => {
    clipboard(true);
    render(<ChatMarkdown text={TABLE} />);

    await pick('Copy as CSV');
    expect(written.text).toEqual(['Name,Role\nAda,Engineer\nBob,Designer']);
  });

  test('copies as HTML that pastes as a real table, with its markup as the plain text', async () => {
    clipboard(true);
    render(<ChatMarkdown text={TABLE} />);

    await pick('Copy as HTML');
    const item = written.items[0]!;
    const text = await (item['text/plain'] as Blob).text();
    expect(text.startsWith('<table dir="ltr"')).toBe(true);
    expect(text).toContain('Ada');
    expect(text).not.toContain('<button');
    expect(await (item['text/html'] as Blob).text()).toBe(`<meta charset="utf-8">${text}`);
  });

  test('copies for chat apps with a rich form beside the text', async () => {
    clipboard(true);
    render(<ChatMarkdown text={TABLE} />);

    await pick('Copy for chat apps');
    const item = written.items[0]!;
    expect(await (item['text/plain'] as Blob).text()).toContain('Ada');
    expect(await (item['text/html'] as Blob).text()).toContain('Ada');
  });

  test('offers no picture where the page has no clipboard for one', async () => {
    clipboard(false);
    render(<ChatMarkdown text={TABLE} />);

    fireEvent.click(page().getByRole('button', { name: 'Copy table' }));
    await settle();
    expect(page().getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['Copy as Markdown', 'Copy as CSV', 'Copy as HTML', 'Copy for chat apps']);
  });

  test('a copy of the answer leaves the copy button out', () => {
    clipboard(true);
    const { container } = render(<ChatMarkdown text={TABLE} />);
    expect(container.querySelector('.chat-markdown-table-container button')?.closest('.select-none')).toBeTruthy();
  });
});
