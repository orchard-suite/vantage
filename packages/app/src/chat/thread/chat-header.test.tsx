// upstream: t3code apps/web/src/components/chat/ChatHeader.browser.test.tsx@9133a6ed9d5a6e6481f7f9ede2f1505c2a3272b6
import { withDom } from '../../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { act, fireEvent, render } from '@testing-library/react';
import { page, settle } from '../testing/page.ts';
import { ChatHeader, resolveRenameCommit } from './chat-header.tsx';

withDom();

const persisted = { title: '' };
const acts = { news: 0, deletes: 0 };

function header(title: string, conversationId: string | null = 'c1') {
  return (
    <>
      <ChatHeader
        conversationId={conversationId}
        title={title}
        onRename={async (next) => {
          persisted.title = next;
        }}
        onNew={() => acts.news++}
        onDelete={() => acts.deletes++}
      />
      <div tabIndex={0}>Outside rename</div>
    </>
  );
}

const titleButton = (title: string): HTMLElement => page().getByRole('button', { name: `Conversation actions for ${title}` });
const renameBox = (): HTMLInputElement | null => page().queryByRole('textbox', { name: 'Conversation title' });

describe("the chat header's title", () => {
  test.each(['blur', 'Enter'] as const)('preserves a concurrent title update when an untouched rename ends with %s', async (finish) => {
    persisted.title = 'New conversation';
    const view = render(header(persisted.title));
    fireEvent.doubleClick(titleButton('New conversation'));
    const input = renameBox()!;
    expect(input.value).toBe('New conversation');
    expect(document.activeElement).toBe(input);

    persisted.title = 'Fix login redirect';
    view.rerender(header(persisted.title));
    const outside = page().getByText('Outside rename');
    if (finish === 'Enter') fireEvent.keyDown(input, { key: 'Enter' });
    else act(() => outside.focus());
    await settle();

    expect(renameBox()).toBeNull();
    expect(document.activeElement).toBe(finish === 'Enter' ? titleButton('Fix login redirect') : outside);
    expect(page().queryByRole('menu')).toBeNull();
    expect(persisted.title).toBe('Fix login redirect');

    view.rerender(header(persisted.title));
    fireEvent.doubleClick(titleButton('Fix login redirect'));
    fireEvent.change(renameBox()!, { target: { value: 'My edited title' } });
    persisted.title = 'Another concurrent title';
    view.rerender(header(persisted.title));
    fireEvent.keyDown(renameBox()!, { key: 'Enter' });
    await settle();
    expect(renameBox()).toBeNull();
    expect(document.activeElement).toBe(titleButton('Another concurrent title'));
    expect(persisted.title).toBe('My edited title');
  });

  test('Escape leaves the title as it was, and a title of spaces is refused', async () => {
    persisted.title = 'The shop';
    render(header(persisted.title));
    fireEvent.doubleClick(titleButton('The shop'));
    fireEvent.change(renameBox()!, { target: { value: 'Something else' } });
    fireEvent.keyDown(renameBox()!, { key: 'Escape' });
    await settle();
    expect(renameBox()).toBeNull();
    expect(persisted.title).toBe('The shop');

    expect(resolveRenameCommit({ title: '   ', originalTitle: 'The shop' })).toEqual({ action: 'reject-empty' });
    expect(resolveRenameCommit({ title: ' The shop ', originalTitle: 'The shop' })).toEqual({ action: 'noop' });
    expect(resolveRenameCommit({ title: ' The dock ', originalTitle: 'The shop' })).toEqual({ action: 'commit', title: 'The dock' });
  });

  test('a click opens the menu: Rename edits the title in place, and New and Delete tell the page', async () => {
    acts.news = 0;
    acts.deletes = 0;
    persisted.title = 'The shop';
    render(header(persisted.title));
    fireEvent.click(titleButton('The shop'));
    await settle();
    fireEvent.click(page().getByRole('menuitem', { name: 'Rename' }));
    await settle(50);
    expect(page().queryByRole('menu')).toBeNull();
    expect(renameBox()).not.toBeNull();
    expect(document.activeElement).toBe(renameBox());
    fireEvent.keyDown(renameBox()!, { key: 'Escape' });
    await settle();

    fireEvent.click(titleButton('The shop'));
    await settle();
    fireEvent.click(page().getByRole('menuitem', { name: 'New conversation' }));
    await settle();
    fireEvent.click(titleButton('The shop'));
    await settle();
    fireEvent.click(page().getByRole('menuitem', { name: 'Delete' }));
    await settle();
    expect(acts).toEqual({ news: 1, deletes: 1 });
  });

  test('the new chat has a plain heading: no menu, and no rename', () => {
    render(header('New conversation', null));
    expect(page().getByRole('heading', { name: 'New conversation' })).not.toBeNull();
    expect(page().queryByRole('button', { name: /Conversation actions/ })).toBeNull();
  });
});
