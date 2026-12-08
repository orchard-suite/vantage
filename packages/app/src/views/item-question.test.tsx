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
});
