/** The persona pick beside the model (VAN-5046 point 7). */
import { withDom } from '../../testing/dom.ts';
import { afterEach, expect, test } from 'bun:test';
import { cleanup, fireEvent, render } from '@testing-library/react';
import type { SproutPersonas } from '../../../../hub/src/sprout/contract.ts';
import { page, settle } from '../testing/page.ts';
import { PersonaPicker } from './persona-picker.tsx';

withDom();
afterEach(async () => {
  cleanup();
  await settle();
});

const LIST: SproutPersonas = { personas: ['default', 'engineer', 'support'], follows: 'engineer' };

function mount(list: SproutPersonas | undefined, persona = '') {
  const picked: string[] = [];
  render(<PersonaPicker list={list} persona={persona} onPersona={(p) => picked.push(p)} hidden={false} />);
  return picked;
}

test("names the conversation's persona, else the one a new conversation follows", () => {
  mount(LIST);
  expect(page().getByRole('button', { name: 'Persona: engineer' })).toBeDefined();
  cleanup();
  mount(LIST, 'support');
  expect(page().getByRole('button', { name: 'Persona: support' })).toBeDefined();
});

test('does not show with one persona open, or before the list is read', () => {
  mount({ personas: ['default'], follows: 'default' });
  expect(page().queryByRole('button', { name: /^Persona:/ })).toBeNull();
  mount(undefined);
  expect(page().queryByRole('button', { name: /^Persona:/ })).toBeNull();
});

test('lists the personas open to the person, and a pick names the one picked', async () => {
  const picked = mount(LIST);
  fireEvent.click(page().getByRole('button', { name: 'Persona: engineer' }));
  await settle();
  const rows = page().getAllByRole('menuitemradio');
  expect(rows.map((r) => r.textContent)).toEqual(['default', 'engineer', 'support']);
  fireEvent.click(rows[2]!);
  await settle();
  expect(picked).toEqual(['support']);
});
