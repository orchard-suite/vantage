// upstream: t3code apps/web/src/components/chat/ProviderStatusBanner.test.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
import { describe, expect, it } from 'bun:test';
import type { SproutModels } from '../../../../hub/src/sprout/contract.ts';
import { dismissProviderStatusBannerForSession, isProviderStatusBannerDismissedForSession, providerStatusBannerKey, providerStatusItem } from './provider-status.tsx';

const failing: SproutModels = { models: [], default: 'harbor-large', reach: { state: 'error', message: 'Could not reach Claude.', checkedAt: '2026-01-05T09:00:00.000Z' } };
const ready: SproutModels = { ...failing, reach: { state: 'ready', checkedAt: '2026-01-05T09:00:00.000Z' } };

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
