// upstream: t3code model.providers@5860bfcc94085d5f1496f85ad251960f8606aa6e
/**
 * A notice above the message box when Claude is out of reach: the hub's
 * last ask for its models failed, and says why. Refresh asks again now.
 * A dismissal lasts the page's session, so opening another conversation
 * cannot bring it back, until what the hub says changes. Sprout has one
 * provider and its hub sets it up, so T3 Code's setup and sign-in paths
 * and its version advice are not here; a spent key is the usage notice's.
 */
import { useSyncExternalStore } from 'react';
import type { SproutModels } from '../../../../hub/src/sprout/contract.ts';
import type { ComposerBannerStackItem } from '../composer/banner.tsx';
import { Button } from '../ui/button.tsx';
import { ErrorIcon, RefreshIcon } from '../ui/icons.tsx';

const PROVIDER = 'Claude';

/** What the notice says, as a key: null when there is nothing to say. A new failure is a new key. */
export function providerStatusBannerKey(models: SproutModels | undefined): string | null {
  const reach = models?.reach;
  if (!reach || reach.state === 'ready') return null;
  return [reach.state, reach.message ?? ''].join('\u0000');
}

// A dismissal lasts the session, not one view, so opening another conversation cannot bring it back.
const dismissedForSession = new Set<string>();
const listeners = new Set<() => void>();

export function dismissProviderStatusBannerForSession(key: string | null): void {
  if (key === null || dismissedForSession.has(key)) return;
  dismissedForSession.add(key);
  for (const listener of listeners) listener();
}

export function isProviderStatusBannerDismissedForSession(key: string | null): boolean {
  return key !== null && dismissedForSession.has(key);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useProviderStatusBannerDismissed(key: string | null): boolean {
  return useSyncExternalStore(subscribe, () => isProviderStatusBannerDismissedForSession(key));
}

/** Claude Code's own words on the failure, or the plain line when it gave none. */
export function providerStatusMessage(models: SproutModels): string {
  return models.reach.message?.trim() || `${PROVIDER} provider is unavailable.`;
}

/** The notice, or none while Claude answers or the person dismissed what it says. */
export function providerStatusItem(input: { readonly models: SproutModels | undefined; readonly dismissed: boolean; readonly refreshing: boolean; readonly onRefresh: () => void }): ComposerBannerStackItem | null {
  const key = providerStatusBannerKey(input.models);
  if (key === null || input.dismissed || !input.models) return null;
  return {
    id: 'provider-status',
    group: 'environment',
    variant: 'error',
    icon: <ErrorIcon />,
    title: `${PROVIDER} provider status`,
    description: providerStatusMessage(input.models),
    actions: (
      <Button size="xs" variant="outline" aria-label={`Refresh ${PROVIDER} provider status`} disabled={input.refreshing} onClick={input.onRefresh}>
        <RefreshIcon />
        {input.refreshing ? 'Refreshing...' : 'Refresh'}
      </Button>
    ),
    dismissLabel: `Dismiss ${PROVIDER} provider error`,
    onDismiss: () => dismissProviderStatusBannerForSession(key),
  };
}
