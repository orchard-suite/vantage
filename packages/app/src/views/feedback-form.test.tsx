import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, render } from '@testing-library/react';
import type { FeedbackPlan } from '../../../hub/src/desk/feedback-words.ts';
import { FeedbackOpener, sendLine } from './feedback-form.tsx';

withDom();

const PLAN: FeedbackPlan = {
  key: 'SW-1',
  title: 'Show the sale price',
  href: '/w/shop/work/SW-1',
  reopen: { to: 'doing', toText: 'Doing', line: 'SW-1 goes to Doing. Your note is kept on SW-1, and it waits in your agents\' queue.' },
  parts: { line: 'Each becomes its own new item, linked back to SW-1, and goes to your agents. No run starts now: each waits in your agents\' queue, and their next session takes it.' },
};

/** Answers the plan on a read and `sent` on a send, keeping each send's form. */
function wire(sent: unknown): { readonly forms: FormData[]; readonly keys: string[] } {
  const forms: FormData[] = [];
  const keys: string[] = [];
  globalThis.fetch = (async (_url: string, init: RequestInit = {}) => {
    if (init.method === 'POST') {
      forms.push(init.body as FormData);
      keys.push((init.headers as Record<string, string>)['idempotency-key'] ?? '');
      return new Response(JSON.stringify(sent), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response(JSON.stringify(PLAN), { status: 200, headers: { 'content-type': 'application/json' } });
  }) as typeof fetch;
  return { forms, keys };
}

const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
});

const settle = () => act(() => new Promise((r) => setTimeout(r, 0)));

describe('the feedback form', () => {
  test('one problem reopens where the plan has a reopen; several, or none to reopen, each become a new item', () => {
    expect(sendLine(PLAN, 1)).toBe(`This reopens SW-1. ${PLAN.reopen!.line}`);
    expect(sendLine(PLAN, 2)).toBe(`Your 2 problems: ${PLAN.parts.line}`);
    expect(sendLine({ ...PLAN, reopen: null }, 1)).toBe(`Your problem: ${PLAN.parts.line}`);
  });

  test('opens only when asked, says what a send does before it, and sends each row with its choice, comment, and files', async () => {
    const w = wire({ way: 'parts', items: [{ key: 'SW-2', href: '/w/shop/work/SW-2' }, { key: 'SW-3', href: '/w/shop/work/SW-3' }], line: '2 new items from SW-1: SW-2, SW-3.' });
    const { getByText, getByLabelText, getAllByRole, queryByRole } = render(<FeedbackOpener itemKey="SW-1" />);
    expect(queryByRole('form')).toBeNull();
    fireEvent.click(getByText('Something is wrong'));
    await settle();
    expect(getByText(sendLine(PLAN, 1))).toBeTruthy();

    fireEvent.click(getByLabelText('It looks wrong'));
    fireEvent.change(getByLabelText('What is wrong, problem 1'), { target: { value: 'The badge is too big.' } });
    const photo = new File([new Uint8Array([1])], 'badge.png', { type: 'image/png' });
    fireEvent.change(getByLabelText('Take a photo for problem 1'), { target: { files: [photo] } });
    expect(getByText('badge.png')).toBeTruthy();

    fireEvent.click(getByText('Add another problem'));
    expect(getByText(sendLine(PLAN, 2))).toBeTruthy();
    expect(getAllByRole('group')).toHaveLength(2);
    fireEvent.change(getByLabelText('What is wrong, problem 2'), { target: { value: 'It should say Sale.' } });
    fireEvent.click(getAllByRole('radio', { name: 'It is not what I asked for' })[1]!);

    fireEvent.click(getByText('Send'));
    await settle();
    expect(w.forms).toHaveLength(1);
    const form = w.forms[0]!;
    expect(JSON.parse(String(form.get('rows')))).toEqual([
      { problem: 'looks', comment: 'The badge is too big.' },
      { problem: 'asked', comment: 'It should say Sale.' },
    ]);
    expect(form.getAll('file-0').map((f) => (f as File).name)).toEqual(['badge.png']);
    expect(form.getAll('file-1')).toEqual([]);
    expect(w.keys[0]).toBeTruthy();
    expect(getByText('2 new items from SW-1: SW-2, SW-3.')).toBeTruthy();
    expect(getByText('SW-2').getAttribute('href')).toBe('/w/shop/work/SW-2');
  });

  test('a row comes off, and a file comes off its row', async () => {
    wire({});
    const { getByText, getAllByText, getByLabelText, queryByText } = render(<FeedbackOpener itemKey="SW-1" />);
    fireEvent.click(getByText('Something is wrong'));
    await settle();
    expect(queryByText('Remove')).toBeNull();
    fireEvent.change(getByLabelText('Add files to problem 1'), { target: { files: [new File(['a'], 'notes.pdf', { type: 'application/pdf' })] } });
    fireEvent.click(getByLabelText('Remove notes.pdf'));
    expect(queryByText('notes.pdf')).toBeNull();
    fireEvent.click(getByText('Add another problem'));
    fireEvent.click(getAllByText('Remove')[1]!);
    expect(queryByText('Problem 2')).toBeNull();
  });
});
