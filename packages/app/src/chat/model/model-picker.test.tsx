// upstream: t3code model.picker@685b2416d7a9347d9f7cce69a6bd09390fc3a863
import { withDom } from '../../testing/dom.ts';
import { afterEach, expect, test } from 'bun:test';
import { cleanup, fireEvent, render } from '@testing-library/react';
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

test('Default goes back to the level the model picks for itself', async () => {
  const { levels } = mount('harbor-large', 'low');
  await open();
  fireEvent.click(page().getByRole('radio', { name: /^Default/ }));
  await settle();
  expect(levels).toEqual([null]);
});

