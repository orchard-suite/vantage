// upstream: t3code apps/web/src/hooks/useHtmlRenderTheme.ts@81067ae2c3be73c6986eb40c315527df1d700d67
/**
 * The theme a page Sprout drew reads: the chat's own colors and faces,
 * under the names a page expects, in the appearance the person wears. It
 * follows the person when they change theme.
 */
import { useMemo, useSyncExternalStore } from 'react';
import { PAGE_THEME } from '../../../../render/src/tokens.ts';
import type { PageTheme } from '../../../../hub/src/sprout/page.ts';

const DARK_QUERY = '(prefers-color-scheme: dark)';

function isDark(): boolean {
  const worn = document.documentElement.getAttribute('data-theme');
  return worn === 'dark' || (worn !== 'light' && matchMedia(DARK_QUERY).matches);
}

// The theme as one string, so it reads as unchanged while the theme holds.
function readTheme(): string {
  const style = getComputedStyle(document.documentElement);
  const variables = Object.fromEntries(Object.entries(PAGE_THEME).flatMap(([page, chat]) => {
    const value = style.getPropertyValue(chat).trim();
    return value === '' ? [] : [[page, value]];
  }));
  return JSON.stringify({ appearance: isDark() ? 'dark' : 'light', variables } satisfies PageTheme);
}

function subscribe(onChange: () => void): () => void {
  const worn = new MutationObserver(onChange);
  worn.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });
  const system = matchMedia(DARK_QUERY);
  system.addEventListener('change', onChange);
  return () => {
    worn.disconnect();
    system.removeEventListener('change', onChange);
  };
}

const NO_THEME = JSON.stringify({ appearance: 'light', variables: {} } satisfies PageTheme);

/** The person's theme as a page reads it; the same object while the theme holds. */
export function usePageTheme(): PageTheme {
  const theme = useSyncExternalStore(subscribe, readTheme, () => NO_THEME);
  return useMemo(() => JSON.parse(theme) as PageTheme, [theme]);
}
