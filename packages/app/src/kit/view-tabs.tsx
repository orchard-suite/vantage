/**
 * View tabs, a piece of the grammar (GRAMMAR.md): the views of one thing
 * as a row of quiet links, the current one pressed, a rule before a group
 * that is not a view of the same rows (Analytics, Lifecycle). On a phone
 * the row folds to one menu button, "View: Board", which a page may set
 * among its header's actions instead (`ViewMenu`).
 */
import type { ViewTab } from '../../../hub/src/web/view-tabs.ts';
import { Icon } from './icon.tsx';
import { MenuButton } from './controls.tsx';

/** The menu button that stands for the tabs on a phone, and shows nowhere else. */
export function ViewMenu({ label, tabs }: { readonly label: string; readonly tabs: readonly ViewTab[] }) {
  const on = tabs.find((t) => t.current) ?? tabs[0];
  return (
    <div className="vtabs-ph">
      <MenuButton label={`View: ${on?.label ?? ''}`} ariaLabel={label} align="left" items={tabs.map((t) => ({ label: `View: ${t.label}${t.from ? `, ${t.from}` : ''}`, href: t.href }))} />
    </div>
  );
}

/** Past this many letters a tab's name ends early in the row, its whole name on the page it opens and in its tip (`.vtab-t`). */
const LONG = 26;

/** The row of tabs; with no menu set apart, the phone's menu with it. */
export function ViewTabs({ label, tabs, menuApart = false }: { readonly label: string; readonly tabs: readonly ViewTab[]; readonly menuApart?: boolean }) {
  return (
    <div className="vtabs-at">
      <nav className="vtabs" aria-label={label}>
        {tabs.map((t) => (
          <a key={t.href} className={t.sep ? 'vtab sep' : 'vtab'} href={t.href} {...(t.current ? { 'aria-current': 'page' as const } : {})} {...(t.view ? { 'data-view': t.view } : {})} {...(t.label.length > LONG ? { title: t.label } : {})}>
            {t.icon ? <Icon name={t.icon} size={14} /> : null}
            <span className="vtab-t">{t.label}</span>
            {t.from ? <small>{t.from}</small> : null}
          </a>
        ))}
      </nav>
      {menuApart ? null : <ViewMenu label={label} tabs={tabs} />}
    </div>
  );
}
