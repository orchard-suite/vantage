import { withDom } from '../../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { act, render } from '@testing-library/react';
import { page } from '../testing/page.ts';
import { ToastProvider, toastManager } from './toast.tsx';
import { stackedToast } from './toast-helpers.ts';
import { shouldRenderConversationToast } from './toast.logic.ts';

withDom();

describe('toastManager', () => {
  test('shows a toast added before any provider mounted', async () => {
    toastManager.add({ type: 'info', title: 'Raised before the first render' });
    render(<ToastProvider>{null}</ToastProvider>);
    expect(await page().findByText('Raised before the first render')).toBeTruthy();
  });

  test('clamps a long error description unless the toast asks for all of it', async () => {
    const clamped = 'Clamped: the peer said no. '.repeat(8);
    const whole = 'Whole: the peer said no. '.repeat(8);
    toastManager.add({ type: 'error', title: 'Clamped error', description: clamped });
    toastManager.add({ type: 'error', title: 'Whole error', description: whole, data: { fullDescription: true } });
    render(<ToastProvider>{null}</ToastProvider>);
    expect((await page().findByText(clamped.trim())).className).toContain('line-clamp-4');
    expect((await page().findByText(whole.trim())).className).not.toContain('line-clamp-4');
  });

  test('a toast for one conversation shows only while that conversation is on screen', async () => {
    const view = render(<ToastProvider active="c-1">{null}</ToastProvider>);
    act(() => {
      toastManager.add({ type: 'info', title: 'About the other conversation', data: { conversation: 'c-2' } });
      toastManager.add({ type: 'info', title: 'About this conversation', data: { conversation: 'c-1' } });
    });
    expect(await page().findByText('About this conversation')).toBeTruthy();
    expect(page().queryByText('About the other conversation')).toBeNull();
    view.rerender(<ToastProvider active="c-2">{null}</ToastProvider>);
    expect(await page().findByText('About the other conversation')).toBeTruthy();
  });

  test('an error offers its words to copy, and a toast that hides the button does not', async () => {
    render(<ToastProvider>{null}</ToastProvider>);
    act(() => {
      toastManager.add({ type: 'error', title: 'Could not send', description: 'The hub refused the turn.' });
    });
    expect(await page().findByRole('button', { name: 'Copy error' })).toBeTruthy();
    act(() => {
      toastManager.add({ type: 'error', title: 'Could not save', description: 'The hub refused the note.', data: { hideCopyButton: true } });
    });
    expect(await page().findByText('Could not save')).toBeTruthy();
    expect(page().getAllByRole('button', { name: 'Copy error' })).toHaveLength(1);
  });
});

describe('toast helpers', () => {
  test('a stacked toast puts its action on its own row and keeps what it was given', () => {
    const toast = stackedToast({ type: 'warning', title: 'Sign in again', actionVariant: 'outline', timeout: 0, data: { conversation: 'c-1' } });
    expect(toast.data).toEqual({ conversation: 'c-1', actionLayout: 'stacked-end', actionVariant: 'outline' });
    expect(toast.timeout).toBe(0);
    expect('description' in toast).toBe(false);
  });

  test('a toast with no conversation shows everywhere', () => {
    expect(shouldRenderConversationToast(undefined, 'c-1')).toBe(true);
    expect(shouldRenderConversationToast({ conversation: null }, null)).toBe(true);
    expect(shouldRenderConversationToast({ conversation: 'c-2' }, 'c-1')).toBe(false);
    expect(shouldRenderConversationToast({ conversation: 'c-2' }, 'c-2')).toBe(true);
  });
});
