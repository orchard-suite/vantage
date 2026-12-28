/** The Library's two tabs, shared knowledge and the reader's own files (VAN-5028 point 12): the same row at every width. */
import type { ViewTab } from '../../../hub/src/web/view-tabs.ts';

export function LibraryTabs({ tabs }: { readonly tabs: readonly ViewTab[] }) {
  return (
    <nav className="lib-tabs" aria-label="Library">
      {tabs.map((t) => (
        <a key={t.href} href={t.href} {...(t.current ? { 'aria-current': 'page' as const } : {})}>
          {t.label}
        </a>
      ))}
    </nav>
  );
}
