import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { cleanup, fireEvent, waitFor } from '@testing-library/react';
import type { AskCard } from '../../../hub/src/tracking/questions.ts';
import { drawIn } from '../testing/frame.tsx';
import { ItemQuestion } from './item-question.tsx';

withDom();
afterEach(() => {
  cleanup();
  sessionStorage.clear();
});

const card: AskCard = { id: 'q1', header: 'Question', text: 'Skip it or build it?', choices: [], multi: false, api: '/api/items/SW-1/answer' };

describe('ItemQuestion', () => {
  test('keeps every keystroke in the answer box', () => {
    const { container } = drawIn(<ItemQuestion card={card} />);
    const box = (): HTMLTextAreaElement => container.querySelector<HTMLTextAreaElement>('.iq-box textarea')!;
    for (const value of ['s', 'sk', 'ski', 'skip']) fireEvent.change(box(), { target: { value } });
    expect(box().value).toBe('skip');
    expect(container.querySelector<HTMLButtonElement>('.iq-box .btn.primary')!.disabled).toBe(false);
  });

  test('on an approval, words alone decide nothing: Send waits for a choice', () => {
    const approval: AskCard = { kind: 'approval', id: 'move:shaping', header: 'Approve the design?', why: 'Nobody builds it until its design has a yes.', text: 'Is the plan good enough to build?', multi: false, api: '/api/v1/approvals/card/SW-1', choices: [{ label: 'Approve', line: 'SW-1 goes to Ready.', then: 'An agent starts on it.' }, { label: 'Send back', line: 'SW-1 goes back to Triage.', then: 'Its writer hears why.', note: 'needed' }] };
    const { container } = drawIn(<ItemQuestion card={approval} />);
    const box = container.querySelector<HTMLTextAreaElement>('.iq-box textarea')!;
    expect(box.placeholder).toBe('A note to go with your choice');
    fireEvent.change(box, { target: { value: 'Looks right.' } });
    expect(container.querySelector<HTMLButtonElement>('.iq-box .btn.primary')!.disabled).toBe(true);
    // Each choice says what picking it starts, since the two differ.
    expect(container.textContent).toContain('SW-1 goes to Ready. An agent starts on it.');
  });

  test('on an item\'s own page one press answers, and a choice that needs words waits for them', async () => {
    const real = globalThis.fetch;
    const sent: unknown[] = [];
    globalThis.fetch = (async (_url: string, init: RequestInit = {}) => (sent.push(JSON.parse(String(init.body))), new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }))) as typeof fetch;
    try {
      const approval: AskCard = { kind: 'approval', id: 'move:shaping', header: 'Approve the design?', text: '**Is the plan good enough to build?**', multi: false, api: '/api/v1/approvals/card/SW-1', choices: [{ label: 'Approve', line: 'SW-1 goes to Ready.' }, { label: 'Send back', line: 'SW-1 goes back to Triage.', note: 'needed' }] };
      const { container, findByText } = drawIn(<ItemQuestion card={approval} short={{ more: false, said: { ask: true } }} onDone={() => undefined} />);
      const press = (label: string): boolean => fireEvent.click([...container.querySelectorAll<HTMLButtonElement>('.iq-go button')].find((b) => b.textContent === label)!);
      // The page's card said the question, so the card does not say it again, and no box shows until one is needed.
      expect(container.textContent).not.toContain('Is the plan good enough to build?');
      expect(container.querySelector('.iq-box')).toBeNull();
      // Send back needs words: the press opens the box and sends nothing.
      press('Send back');
      expect(sent).toEqual([]);
      fireEvent.change(container.querySelector<HTMLTextAreaElement>('.iq-box textarea')!, { target: { value: 'Name the fee.' } });
      fireEvent.click(await findByText('Send'));
      await waitFor(() => expect(sent).toEqual([{ question: 'move:shaping', option: 'Send back', text: 'Name the fee.' }]));
      cleanup();
      // A question's choice is its answer, in one press.
      const asked: AskCard = { ...card, choices: [{ label: 'Skip it', line: 'Nothing is built.' }, { label: 'Build it', line: 'It takes a day.', pick: true, because: 'It is asked for weekly.' }] };
      const q = drawIn(<ItemQuestion card={asked} short={{ more: false, said: { ask: true } }} onDone={() => undefined} />).container;
      fireEvent.click(q.querySelectorAll<HTMLButtonElement>('.iq-opt')[1]!);
      await waitFor(() => expect(sent[1]).toEqual({ question: 'q1', option: 'Build it' }));
    } finally {
      globalThis.fetch = real;
    }
  });

  test('a Start card or a form inside a card of its host never says again what the host says', () => {
    const start: AskCard = { ...card, header: 'The till needs a change first', why: 'Refunds fail at the till.', text: 'An agent cannot reach it.', start: { title: 'Mend the till', done: ['A refund works.'], templates: [] } };
    const form: AskCard = { ...card, header: 'Who owns the till?', why: 'Nobody is named.', text: '**Who answers for it?**', fields: [{ name: 'who', label: 'Their name' }] };
    for (const [c, left] of [[start, 'An agent cannot reach it.'], [form, 'Who answers for it?']] as const) {
      const all = drawIn(<ItemQuestion card={c} />).container.textContent!;
      expect([all.includes(c.header), all.includes(c.why!)]).toEqual([true, true]);
      cleanup();
      const on = drawIn(<ItemQuestion card={c} short={{ more: false, said: { why: true } }} />).container.textContent!;
      expect([on.includes(c.header), on.includes(c.why!), on.includes(left)]).toEqual([false, false, true]);
      cleanup();
      const stage = drawIn(<ItemQuestion card={c} inside />).container.textContent!;
      expect([stage.includes(c.header), stage.includes(c.why!)]).toEqual([false, true]);
      cleanup();
    }
  });

  test('a card has three ways out, and each says what it does', () => {
    const open: AskCard = { ...card, ways: { explain: '/api/v1/cards/SW-1/explain', back: '/api/v1/cards/SW-1/back', item: 'SW-1' }, then: 'Your answer goes to the agent working on SW-1.' };
    const { container } = drawIn(<ItemQuestion card={open} />);
    expect(container.querySelector('.iq-foot')!.textContent).toContain('Your answer goes to the agent working on SW-1.');
    // Explain and Something else sit under it, and neither is the answer.
    const out = [...container.querySelectorAll<HTMLButtonElement>('.iq-out button')];
    expect(out.map((b) => b.textContent)).toEqual(['Explain', 'Something else']);
    expect(container.textContent).toContain('Neither one answers.');
  });

  test('an explanation shows on the card, and the question is still open under it', () => {
    const explained: AskCard = { ...card, ways: { explain: '/api/v1/cards/SW-1/explain', back: '/api/v1/cards/SW-1/back', item: 'SW-1' }, explained: { text: 'You are asked whether to build the cache now.', by: 'sprout' } };
    const { container } = drawIn(<ItemQuestion card={explained} />);
    const box = container.querySelector('.iq-explained')!;
    expect(box.textContent).toContain('Explained by Sprout');
    expect(box.textContent).toContain('You are asked whether to build the cache now.');
    expect(box.textContent).toContain('The question is still open.');
    expect(container.querySelector('.iq-box textarea')).not.toBeNull();
    expect(container.querySelector('.iq-out button')!.textContent).toBe('Explain again');
    // While its agent writes, the card says who is writing.
    cleanup();
    const writing = drawIn(<ItemQuestion card={{ ...explained, explained: { writing: 'agent' } }} />).container;
    expect(writing.querySelector('.iq-explained')!.textContent).toContain('The agent working on SW-1 is writing the explanation.');
  });

  test('a question with fields is one card: send stays off until each needed box is filled, and one press sends the values and the yes together', async () => {
    const real = globalThis.fetch;
    const sent: unknown[] = [];
    globalThis.fetch = (async (_url: string, init: RequestInit = {}) => (sent.push(JSON.parse(String(init.body))), new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }))) as typeof fetch;
    try {
      const asked: AskCard = { id: 'q2', header: 'Who owns the group?', text: '**Who owns the support group?**', multi: false, api: '/api/v1/items/SW-1/answer', fields: [{ name: 'owners', label: 'Owners', kind: 'lines' }, { name: 'note', label: 'Note', optional: true }], choices: [{ label: 'Make the group', line: 'Sends these values.' }] };
      const { container } = drawIn(<ItemQuestion card={asked} onDone={() => undefined} />);
      const send = (): HTMLButtonElement => [...container.querySelectorAll<HTMLButtonElement>('.iq-acts button')].find((b) => b.textContent === 'Make the group')!;
      expect(container.querySelectorAll('.iq-field').length).toBe(2);
      expect(send().disabled).toBe(true);
      fireEvent.change(container.querySelector<HTMLTextAreaElement>('.iq-field textarea')!, { target: { value: 'one@example.com\ntwo@example.com' } });
      expect(send().disabled).toBe(false);
      fireEvent.click(send());
      await waitFor(() => expect(sent).toEqual([{ question: 'q2', option: 'Make the group', values: { owners: 'one@example.com\ntwo@example.com' } }]));
    } finally {
      globalThis.fetch = real;
    }
  });
});
