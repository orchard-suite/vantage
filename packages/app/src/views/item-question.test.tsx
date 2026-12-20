import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { cleanup, fireEvent } from '@testing-library/react';
import type { AskCard } from '../../../hub/src/tracking/questions.ts';
import { drawIn } from '../testing/frame.tsx';
import { ItemQuestion } from './item-question.tsx';

withDom();
afterEach(cleanup);

const card: AskCard = { id: 'q1', header: 'Question', text: 'Skip it or build it?', choices: [], multi: false, api: '/api/items/SW-1/answer' };

describe('ItemQuestion', () => {
  test('keeps every keystroke in the answer box', () => {
    const { container } = drawIn(<ItemQuestion card={card} />);
    const box = (): HTMLTextAreaElement => container.querySelector<HTMLTextAreaElement>('.iq-box textarea')!;
    for (const value of ['s', 'sk', 'ski', 'skip']) fireEvent.change(box(), { target: { value } });
    expect(box().value).toBe('skip');
    expect(container.querySelector<HTMLButtonElement>('.iq-box button')!.disabled).toBe(false);
  });

  test('on an approval, words alone decide nothing: Send waits for a choice', () => {
    const approval: AskCard = { kind: 'approval', id: 'move:shaping', header: 'Approve the design?', why: 'Nobody builds it until its design has a yes.', text: 'Is the plan good enough to build?', multi: false, api: '/api/v1/approvals/card/SW-1', choices: [{ label: 'Approve', line: 'SW-1 goes to Ready.', then: 'An agent starts on it.' }, { label: 'Send back', line: 'SW-1 goes back to Triage.', then: 'Its writer hears why.', note: 'needed' }] };
    const { container } = drawIn(<ItemQuestion card={approval} />);
    const box = container.querySelector<HTMLTextAreaElement>('.iq-box textarea')!;
    expect(box.placeholder).toBe('A note to go with your choice');
    fireEvent.change(box, { target: { value: 'Looks right.' } });
    expect(container.querySelector<HTMLButtonElement>('.iq-box button')!.disabled).toBe(true);
    // Each choice says what picking it starts, since the two differ.
    expect(container.textContent).toContain('SW-1 goes to Ready. An agent starts on it.');
  });

  test('a card has three ways out, and each says what it does', () => {
    const open: AskCard = { ...card, ways: { explain: '/api/v1/cards/SW-1/explain', back: '/api/v1/cards/SW-1/back', item: 'SW-1' }, then: 'Your answer goes to the agent working on SW-1.' };
    const { container } = drawIn(<ItemQuestion card={open} />);
    // Answer: the box says it is the answer, beside Send.
    expect(container.querySelector('.iq-foot')!.textContent).toContain('This box is your answer. Your answer goes to the agent working on SW-1.');
    // Explain and Something else sit under it, and neither is the answer.
    const out = [...container.querySelectorAll<HTMLButtonElement>('.iq-out button')];
    expect(out.map((b) => b.textContent)).toEqual(['Explain', 'Something else']);
    for (const b of out) expect(b.title).toContain('The question stays open.');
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
});
