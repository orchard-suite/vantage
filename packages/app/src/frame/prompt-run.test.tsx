import { withDom } from '../testing/dom.ts';
import { expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { SPROUT_API } from '../../../hub/src/sprout/contract.ts';
import { promptHtml } from '../../../render/src/doc-prompt.ts';
import { setPeople } from '../lib/people.ts';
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
  expect(screen.getByText('Sprout did not start: every seat is busy. Nothing was sent. Pick a space to try again.')).toBeDefined();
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

test('a prompt with a blank left empty is never sent, by a pick or by Enter, and what is sent is the words with every blank filled in', async () => {
  const sent = wire(() => ({ id: 'cnv_2' }));
  history.replaceState(null, '', '/w/harbor/d/time');
  const words = 'Where did {{Person: person}} log time {{Period: last week | last month}}? Do not write {{Person}} or \\{{Name}}.';
  const screen = drawIn(
    <>
      <main id="main" dangerouslySetInnerHTML={{ __html: promptHtml({ words, hidden: false }) }} />
      <PromptRuns frame={testFrame()} page={undefined} space="harbor" docks loading={false} say={() => undefined} />
    </>,
  );
  await settle();
  setPeople({ 'bea@example.com': 'Bea Example', 'ada@example.com': 'Ada Example' }, 'full');
  fireEvent.click(screen.getByText('Open in Sprout'));
  const harbor = screen.getAllByRole('option')[0]!;
  const person = screen.getByLabelText('Person');
  expect(document.activeElement).toBe(person);
  fireEvent.click(harbor);
  expect(screen.getByText('Fill this in first. Nothing was sent.')).toBeDefined();
  // Enter in the form fills in and moves on; it never picks the space that is lit.
  fireEvent.change(person, { target: { value: 'be' } });
  fireEvent.keyDown(person, { key: 'Enter' });
  expect((person as HTMLInputElement).value).toBe('Bea Example (bea@example.com)');
  expect(document.activeElement?.textContent).toBe('last week');
  fireEvent.click(harbor);
  expect(screen.getByText('Pick one first. Nothing was sent.')).toBeDefined();
  await settle();
  expect(sent).toEqual([]);
  fireEvent.click(screen.getByText('last month'));
  const text = 'Where did Bea Example (bea@example.com) log time last month? Do not write Bea Example (bea@example.com) or {{Name}}.';
  expect(screen.getByRole('dialog').querySelector('.say p')?.textContent).toBe(text);
  fireEvent.click(harbor);
  await settle();
  expect(sent.length).toBe(1);
  expect(sent[0]).toMatchObject({ body: { space: 'harbor', say: { text } } });
});
