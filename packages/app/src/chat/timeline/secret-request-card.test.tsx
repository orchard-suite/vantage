import { withDom } from '../../testing/dom.ts';
import { afterEach, expect, test } from 'bun:test';
import { cleanup, fireEvent, render } from '@testing-library/react';
import type { Answer } from '../../../../hub/src/sprout/contract.ts';
import { page, settle } from '../testing/page.ts';
import { SecretAskCtx, SecretRequestCard, type OnSecret } from './secret-request-card.tsx';

withDom();
afterEach(async () => {
  cleanup();
  await settle();
});

const BODY = { kind: 'secret', name: 'orrery/read', label: 'The Orrery read token', reason: 'The Orrery connector reads the catalog with it.', replaces: false } as const;

function mount(o: { waiting?: string | undefined; answer?: Answer; refuse?: string; replaces?: boolean } = {}) {
  const calls: string[] = [];
  const on: OnSecret = {
    waiting: 'waiting' in o ? o.waiting : 's1',
    save: async (ask, value) => {
      calls.push(`save ${ask} ${value}`);
      if (o.refuse) throw new Error(o.refuse);
    },
    decline: async (ask) => void calls.push(`decline ${ask}`),
  };
  render(
    <SecretAskCtx value={on}>
      <SecretRequestCard id="s1" body={{ ...BODY, replaces: o.replaces ?? false }} answer={o.answer} />
    </SecretAskCtx>,
  );
  return calls;
}

const field = (): HTMLInputElement => page().getByLabelText('The Orrery read token') as HTMLInputElement;

test('the card masks the value, shows it on request, and saves it once to the store under its name', async () => {
  const calls = mount();
  expect(page().getByText("Stored in the hub's sealed store as orrery/read. Sprout never sees the value.")).toBeTruthy();
  expect(field().type).toBe('password');
  expect((page().getByRole('button', { name: 'Save securely' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.change(field(), { target: { value: 'tok-1' } });
  fireEvent.click(page().getByRole('button', { name: 'Show The Orrery read token' }));
  expect(field().type).toBe('text');
  fireEvent.submit(field().closest('form')!);
  fireEvent.submit(field().closest('form')!);
  await settle();
  expect(calls).toEqual(['save s1 tok-1']);
  // The field empties as it goes, so a browser never offers to keep it as a login.
  expect(field().value).toBe('');
});

test('a refused save puts the value back and says why; Decline answers with nothing stored', async () => {
  const calls = mount({ refuse: 'Platform admin required' });
  fireEvent.change(field(), { target: { value: 'tok-1' } });
  fireEvent.click(page().getByRole('button', { name: 'Save securely' }));
  await settle();
  expect(page().getByRole('alert').textContent).toBe('Platform admin required');
  expect(field().value).toBe('tok-1');
  fireEvent.click(page().getByRole('button', { name: 'Decline' }));
  await settle();
  expect(calls).toEqual(['save s1 tok-1', 'decline s1']);
});

test('the card says when it replaces a stored secret, and once answered or no longer asked it is one line', () => {
  mount({ replaces: true });
  expect(page().getByText('Replaces the secret stored as orrery/read. Sprout never sees the value.')).toBeTruthy();
  cleanup();
  mount({ answer: { saved: true } });
  expect(page().getByText('The Orrery read token · Saved')).toBeTruthy();
  expect(page().queryByRole('textbox')).toBeNull();
  cleanup();
  mount({ answer: {} });
  expect(page().getByText('The Orrery read token · Declined')).toBeTruthy();
  cleanup();
  mount({ waiting: undefined });
  expect(page().getByText('The Orrery read token · No longer asked')).toBeTruthy();
});
