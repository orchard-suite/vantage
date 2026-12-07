// upstream: t3code apps/web/src/components/chat/ProviderStatusBanner.test.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
import { describe, expect, it } from 'bun:test';
import type { SproutModels } from '../../../../hub/src/sprout/contract.ts';
import { dismissProviderStatusBannerForSession, isProviderStatusBannerDismissedForSession, providerStatusBannerKey, providerStatusItem, providerStatusMessage } from './provider-status.tsx';

const failing: SproutModels = { models: [], default: 'harbor-large', reach: { state: 'error', message: 'Could not reach Claude.', checkedAt: '2026-01-05T09:00:00.000Z' } };
const ready: SproutModels = { ...failing, reach: { state: 'ready', checkedAt: '2026-01-05T09:00:00.000Z' } };

describe('the provider banner', () => {
  it('shows only while Claude is out of reach, and says what Claude Code said or the plain line', () => {
    expect(providerStatusBannerKey(undefined)).toBeNull();
    expect(providerStatusBannerKey(ready)).toBeNull();
    expect(providerStatusBannerKey(failing)).not.toBeNull();
    expect(providerStatusMessage(failing)).toBe('Could not reach Claude.');
    const { message: _message, ...bare } = failing.reach;
    expect(providerStatusMessage({ ...failing, reach: bare })).toBe('Claude provider is unavailable.');
  });
});

describe('banner dismissal', () => {
  it('keeps a dismissed status hidden in other views until the status changes', () => {
    const key = providerStatusBannerKey(failing);
    expect(isProviderStatusBannerDismissedForSession(key)).toBe(false);
    const item = providerStatusItem({ models: failing, dismissed: false, refreshing: false, onRefresh: () => undefined });
    item?.onDismiss?.();
    expect(isProviderStatusBannerDismissedForSession(providerStatusBannerKey(failing))).toBe(true);
    expect(providerStatusItem({ models: failing, dismissed: true, refreshing: false, onRefresh: () => undefined })).toBeNull();
    const other = { ...failing, reach: { ...failing.reach, message: 'Credential refused.' } };
    expect(isProviderStatusBannerDismissedForSession(providerStatusBannerKey(other))).toBe(false);
    dismissProviderStatusBannerForSession(null);
  });
});
