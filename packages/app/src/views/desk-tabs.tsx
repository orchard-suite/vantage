/** The Desk's pages as tabs (VAN-5108), shown once there is more than one to pick. */
import type { DeskTab } from '../../../hub/src/web/desk-tabs.ts';

export function DeskTabs({ tabs }: { readonly tabs: readonly DeskTab[] }) {
  if (tabs.length < 2) return null;
  return (
    <nav className="dtabs" aria-label="Desk">
      {tabs.map((t) => (
        <a key={t.href} href={t.href} {...(t.on ? { 'aria-current': 'page' as const } : {})}>
          {t.label}
        </a>
      ))}
    </nav>
  );
}
