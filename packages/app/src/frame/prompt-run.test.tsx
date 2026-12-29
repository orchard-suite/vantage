import { withDom } from '../testing/dom.ts';
import { expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { SPROUT_API } from '../../../hub/src/sprout/contract.ts';
import { promptHtml } from '../../../render/src/doc-prompt.ts';
import { drawIn, testFrame } from '../testing/frame.tsx';
import { Reply, settle, wire, withWire } from '../testing/wire.ts';
import { dock } from './dock-store.ts';
import { PromptRuns } from './prompt-run.tsx';

withDom();
withWire();

test('a page sends no prompt by itself: a link to one, the press that opens it, and a key held from that press send nothing, and only a pick does, once', async () => {
  let up = false;
  const sent = wire(() => (up ? { id: 'cnv_1' } : new Reply(429, { error: 'every seat is busy' })));
  history.replaceState(null, '', '/w/harbor/d/machines?prompt=find-what-filled-the-disk');
  const page = { href: '/w/harbor/d/machines', title: 'Harbor machines', decl: { things: [], acts: [] } };
  const screen = drawIn(
    <>
      <main id="main" dangerouslySetInnerHTML={{ __html: promptHtml({ title: 'Find what filled the disk', words: 'What filled the disk?', hidden: false }) }} />
      <PromptRuns frame={testFrame()} page={page as never} space="harbor" docks loading={false} say={() => undefined} />
    </>,
  );
  await settle();
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.click(screen.getByText('Open in Sprout'));
  const dialog = screen.getByRole('dialog');
  expect(dialog.querySelector('.say')?.textContent).toBe('Find what filled the diskWhat filled the disk?');
  const harbor = screen.getAllByRole('option')[0]!;
  expect(harbor.textContent).toContain('Harbor');
  fireEvent.keyDown(dialog, { key: 'Enter', repeat: true });
  await settle();
  expect(sent).toEqual([]);
  // A refusal says why and keeps the words, and the next pick tries again.
  fireEvent.click(harbor);
  await settle();
  expect(screen.getByRole('alert').textContent).toBe('Sprout did not start: every seat is busy. Nothing was sent. Pick a space to try again.');
  up = true;
  act(() => {
    fireEvent.click(harbor);
    fireEvent.click(harbor);
  });
  await settle();
  expect(sent.length).toBe(2);
  expect(sent[1]).toMatchObject({ url: SPROUT_API, method: 'POST', body: { space: 'harbor', say: { text: 'What filled the disk?', page: { href: page.href, title: page.title } } } });
  expect(dock.get()).toMatchObject({ open: true, conversation: 'cnv_1' });
  expect(screen.queryByRole('dialog')).toBeNull();
});
