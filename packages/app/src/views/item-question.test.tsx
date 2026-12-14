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
    const approval: AskCard = { kind: 'approval', id: 'move:shaping', header: 'Approve the plan?', why: 'Nobody builds it until its plan has a yes.', text: 'Is the plan good enough to build?', multi: false, api: '/api/v1/approvals/card/SW-1', choices: [{ label: 'Approve', line: 'SW-1 goes to Ready.', then: 'An agent starts on it.' }, { label: 'Send back', line: 'SW-1 goes back to Triage.', then: 'Its writer hears why.', note: 'needed' }] };
    const { container } = drawIn(<ItemQuestion card={approval} />);
    const box = container.querySelector<HTMLTextAreaElement>('.iq-box textarea')!;
    expect(box.placeholder).toBe('A note to go with your choice');
    fireEvent.change(box, { target: { value: 'Looks right.' } });
    expect(container.querySelector<HTMLButtonElement>('.iq-box button')!.disabled).toBe(true);
    // Each choice says what picking it starts, since the two differ.
    expect(container.textContent).toContain('SW-1 goes to Ready. An agent starts on it.');
  });
});
