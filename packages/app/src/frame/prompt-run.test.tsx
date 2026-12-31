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

test('a blank for a thing in Orrery sends the picked thing with its link, drops a pick from another project, keeps words of the reader\'s own, and is a plain field when Orrery is away', async () => {
  let up = true;
  const site = { id: 'project:site', title: 'Comet site', link: 'https://forge.example.com/site' };
  const build = { id: 'pipeline:9', title: 'Nightly build', link: 'https://forge.example.com/9' };
  const sent = wire((url) => {
    if (!url.startsWith('/api/v1/orrery/things')) return { id: 'cnv_3' };
    if (!up) return new Reply(502, { error: 'the catalog is away' });
    const q = new URL(url, 'http://hub.test').searchParams;
    if (q.get('kind') === 'pipeline') return q.get('in') === site.id ? { things: [build], total: 1 } : { things: [], total: 40 };
    if (!q.get('q')) return { things: [site], total: 9 };
    return 'comet site'.includes(q.get('q')!.toLowerCase()) ? { things: [site], total: 1, exact: q.get('q')!.toLowerCase() === 'comet site' ? 1 : 0 } : { things: [], total: 0, exact: 0 };
  });
  history.replaceState(null, '', '/w/harbor/d/builds');
  const draw = () => drawIn(
    <>
      <main id="main" dangerouslySetInnerHTML={{ __html: promptHtml({ words: 'Why did {{Pipeline: orrery:pipeline in project}} fail in {{Project: orrery:project}}?', hidden: false }) }} />
      <PromptRuns frame={testFrame()} page={undefined} space="harbor" docks loading={false} say={() => undefined} />
    </>,
  );
  let screen = draw();
  await settle();
  fireEvent.click(screen.getByText('Open in Sprout'));
  await settle();
  const said = () => screen.getByRole('dialog').querySelector('.say p')?.textContent;
  const project = screen.getByLabelText('Project') as HTMLInputElement;
  const pipeline = screen.getByLabelText('Pipeline') as HTMLInputElement;
  const typed = async (field: HTMLInputElement, value: string) => {
    act(() => field.focus());
    fireEvent.change(field, { target: { value } });
    await settle();
  };
  await typed(project, 'comet');
  expect(screen.getByText('Use "comet" as typed')).toBeDefined();
  fireEvent.click(screen.getByText('Comet site'));
  await settle();
  act(() => pipeline.focus());
  await settle();
  fireEvent.click(screen.getByText('Nightly build'));
  expect(said()).toBe('Why did Nightly build (https://forge.example.com/9) fail in Comet site (https://forge.example.com/site)?');
  await typed(project, 'The old till');
  expect(said()).toBe('Why did Pipeline fail in The old till?');
  act(() => project.blur());
  await settle();
  expect(screen.getByText('Orrery shows you no project with this name. It goes as you typed it.')).toBeDefined();
  // The exact name typed by hand is the thing.
  await typed(project, 'comet  Site');
  act(() => project.blur());
  await settle();
  expect(said()).toBe('Why did Pipeline fail in Comet site (https://forge.example.com/site)?');
  screen.unmount();

  up = false;
  screen = draw();
  await settle();
  fireEvent.click(screen.getByText('Open in Sprout'));
  await settle();
  for (const name of ['Pipeline', 'Project']) fireEvent.change(screen.getByLabelText(name), { target: { value: `my ${name}` } });
  await settle();
  fireEvent.click(screen.getAllByRole('option')[0]!);
  await settle();
  expect(sent.at(-1)).toMatchObject({ body: { say: { text: 'Why did my Pipeline fail in my Project?' } } });
});
