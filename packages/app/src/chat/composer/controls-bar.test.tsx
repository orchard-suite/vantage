import { withDom } from '../../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { cleanup, render } from '@testing-library/react';
import { ComposerControlsBar } from './controls-bar.tsx';

withDom();
afterEach(cleanup);

const bar = (measuredHiddenBlockCount: number, iconOnlyBlockCount = 0) =>
  render(
    <div>
      <ComposerControlsBar modelPicker={undefined} pickerOpen={false} onPickerOpenChange={() => undefined} mode="plan" onMode={() => undefined} collapsed={false} hidden={false} measuredHiddenBlockCount={measuredHiddenBlockCount} iconOnlyBlockCount={iconOnlyBlockCount} />
    </div>,
  ).container;

describe('the controls under the box', () => {
  test('the plan block answers composer.mode while it fits, and the overflow menu stays out of reach', () => {
    const row = bar(0);
    const block = row.querySelector('[data-resting-block="mode"]');
    expect(block?.hasAttribute('aria-hidden')).toBe(false);
    expect(block?.querySelector('[data-composer-shortcut="composer.mode"]')).not.toBeNull();
    expect(row.querySelector('[data-resting-controls-overflow]')?.getAttribute('aria-hidden')).toBe('true');
    expect(row.querySelectorAll('[data-composer-shortcut="composer.mode"]')).toHaveLength(1);
  });

  test('once the row is too narrow, the overflow menu holds the plan block and its shortcut', () => {
    const row = bar(1);
    expect(row.querySelector('[data-resting-block="mode"]')?.getAttribute('aria-hidden')).toBe('true');
    const overflow = row.querySelector('[data-resting-controls-overflow]');
    expect(overflow?.hasAttribute('aria-hidden')).toBe(false);
    const owners = [...row.querySelectorAll('[data-composer-shortcut="composer.mode"]')];
    expect(owners).toHaveLength(1);
    expect(owners[0]?.getAttribute('aria-label')).toBe('More composer controls');
  });

  test('a block shown as its icon alone keeps its label for readers but out of the row', () => {
    const row = bar(0, 1);
    expect(row.querySelector('[data-resting-block="mode"]')?.getAttribute('data-composer-block-icon-only')).toBe('true');
    expect(row.querySelector('[data-composer-control-label]')?.textContent).toBe('Plan');
  });
});
