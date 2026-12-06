// upstream: t3code timeline.plan@93fe0b6f6c4544437916a8a9c025bf601ca6a4d4
import { withDom } from '../../testing/dom.ts';
import { afterEach, expect, test } from 'bun:test';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { page } from '../testing/page.ts';
import { ProposedPlanCard } from './proposed-plan-card.tsx';

withDom();
afterEach(cleanup);

test('collapses a long plan whose lines end in bare carriage returns', () => {
  const plan = ['# Plan', ...Array.from({ length: 21 }, (_, i) => `- Step ${i + 1}`)].join('\r');
  render(<ProposedPlanCard planMarkdown={plan} />);
  expect(page().queryByText('Step 21')).toBeNull();
  fireEvent.click(page().getByRole('button', { name: 'Expand plan' }));
  expect(page().getByText('Step 21')).toBeTruthy();
});
