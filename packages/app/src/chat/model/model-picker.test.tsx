// upstream: t3code model.picker@5860bfcc94085d5f1496f85ad251960f8606aa6e
import { withDom } from '../../testing/dom.ts';
import { afterEach, expect, test } from 'bun:test';
import { act, cleanup, fireEvent, render } from '@testing-library/react';
import type { Effort, SproutModels } from '../../../../hub/src/sprout/contract.ts';
import { page, settle } from '../testing/page.ts';
import { ModelPicker } from './model-picker.tsx';

withDom();
// React's last passive work runs before the test DOM goes.
afterEach(async () => {
  cleanup();
  await settle();
});

const MODELS: SproutModels = {
  models: [
    { value: 'harbor-large', name: 'Harbor Large', description: 'The most able', efforts: ['low', 'medium', 'high', 'max'] },
    { value: 'harbor-small', name: 'Harbor Small', description: 'Quick', efforts: [] },
    { value: 'quay-fast', name: 'Quay Fast', description: 'Fastest', efforts: ['low', 'high'] },
  ],
  default: 'harbor-large',
  reach: { state: 'ready', checkedAt: '2026-01-05T09:00:00.000Z' },
};

function mount(model = '', effort?: Effort) {
  const picked: string[] = [];
  const levels: (Effort | null)[] = [];
  render(<ModelPicker models={MODELS} model={model} effort={effort} onModel={(m) => picked.push(m)} onEffort={(e) => levels.push(e)} />);
  return { picked, levels };
}

const open = async (): Promise<void> => {
  fireEvent.click(page().getByRole('button', { name: /^Model:/ }));
  await settle();
};
const rows = (): string[] => page().queryAllByRole('option').map((row) => row.textContent ?? '');

test("the trigger names the conversation's model, or the hub's default, with its level", () => {
  mount('', 'high');
  expect(page().getByRole('button', { name: 'Model: Harbor Large, High thinking' })).toBeTruthy();
  cleanup();
  mount('harbor-small', 'high');
  // A model that takes no level shows none, whatever was picked before.
  expect(page().getByRole('button', { name: 'Model: Harbor Small' })).toBeTruthy();
});

test('the list searches by name, and a pick sends the model', async () => {
  const { picked } = mount();
  await open();
  expect(rows()).toEqual(['Harbor Large', 'Harbor Small', 'Quay Fast']);
  fireEvent.change(page().getByRole('combobox', { name: 'Search models' }), { target: { value: 'quay' } });
  await settle();
  expect(rows()).toEqual(['Quay Fast']);
  fireEvent.click(page().getByRole('option', { name: 'Quay Fast' }));
  await settle();
  expect(picked).toEqual(['quay-fast']);
});

test("the level column offers the model's levels and its default, and a level is sent as picked", async () => {
  const { levels } = mount('harbor-large', 'high');
  await open();
  const group = page().getByRole('radiogroup', { name: 'Thinking' });
  const options = Array.from(group.querySelectorAll('[role="radio"]')).map((r) => [r.getAttribute('data-effort-level'), r.getAttribute('aria-checked')]);
  expect(options).toEqual([
    ['Default', 'false'],
    ['Low', 'false'],
    ['Medium', 'false'],
    ['High', 'true'],
    ['Max', 'false'],
  ]);
  fireEvent.click(page().getByRole('radio', { name: 'Max' }));
  await settle();
  expect(levels).toEqual(['max']);
});

test('Default goes back to the level the model picks for itself', async () => {
  const { levels } = mount('harbor-large', 'low');
  await open();
  fireEvent.click(page().getByRole('radio', { name: /^Default/ }));
  await settle();
  expect(levels).toEqual([null]);
});

test('Up and Down move between levels, and a typed letter finds one', async () => {
  mount('harbor-large', 'low');
  await open();
  const low = page().getByRole('radio', { name: 'Low' });
  act(() => low.focus());
  act(() => void fireEvent.keyDown(low, { key: 'ArrowDown' }));
  expect(document.activeElement?.getAttribute('data-effort-level')).toBe('Medium');
  act(() => void fireEvent.keyDown(document.activeElement!, { key: 'm' }));
  expect(document.activeElement?.getAttribute('data-effort-level')).toBe('Max');
  await settle();
});
