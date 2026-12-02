/**
 * View tabs, a piece of the grammar (GRAMMAR.md): the views of one thing
 * as a row of quiet links, the current one pressed, a rule before a group
 * that is not a view of the same rows (Analytics, Lifecycle). On a phone
 * the row folds to one menu button, "View: Board", so the content starts
 * near the top; a page may set that button among its header's actions
 * instead (`viewMenu`). A tab may carry `data-view` for a page that
 * remembers the pick.
 */
import { escapeHtml } from './html.ts';
import { ico, type IconName } from './icons.ts';
import { menuButton } from './grammar.ts';

export interface ViewTab {
  readonly label: string;
  readonly href: string;
  readonly icon?: IconName;
  readonly current?: boolean;
  /** A rule before this tab: it starts another group. */
  readonly sep?: boolean;
  /** The view it names, for a page that remembers the pick. */
  readonly view?: string;
}

/** The menu button that stands for the tabs on a phone, and shows nowhere else. */
export function viewMenu(label: string, tabs: readonly ViewTab[]): string {
  const on = tabs.find((t) => t.current);
  return `<div class="vtabs-ph">${menuButton({ label: `View: ${on?.label ?? tabs[0]?.label ?? ''}`, ariaLabel: label, align: 'left', items: tabs.map((t) => ({ label: `View: ${t.label}`, href: t.href })) })}</div>`;
}

/** The row of tabs, and with no menu set apart, the menu that stands for it on a phone. */
export function viewTabs(label: string, tabs: readonly ViewTab[], opts: { readonly menuApart?: boolean } = {}): string {
  const row = tabs.map((t) => `<a class="vtab${t.sep ? ' sep' : ''}" href="${escapeHtml(t.href)}"${t.current ? ' aria-current="page"' : ''}${t.view ? ` data-view="${escapeHtml(t.view)}"` : ''}>${t.icon ? ico(t.icon, 14) : ''}${escapeHtml(t.label)}</a>`).join('');
  return `<div class="vtabs-at"><nav class="vtabs" aria-label="${escapeHtml(label)}">${row}</nav>${opts.menuApart ? '' : viewMenu(label, tabs)}</div>`;
}

export const VIEW_TABS_CSS = `
.vtabs-at{min-width:0}
.vtabs{display:flex;gap:2px;flex-wrap:wrap}
.vtab{height:28px;padding:0 9px;border-radius:var(--r-s);display:inline-flex;align-items:center;gap:6px;color:var(--muted);font:var(--w-medium) var(--fs-s) var(--font);text-decoration:none;white-space:nowrap}
.vtab:hover{background:var(--hover);color:var(--ink)}
.vtab[aria-current=page]{background:var(--press);color:var(--ink)}
.vtab.sep{margin-left:8px;position:relative}
.vtab.sep::before{content:"";position:absolute;left:-6px;top:6px;bottom:6px;width:1px;background:var(--line2)}
.vtabs-ph{display:none}
@container main (max-width:1000px){.vtab>svg{display:none}.vtab{padding:0 8px}}
@media (max-width:640px){.vtabs{display:none}.vtabs-at:not(:has(.vtabs-ph)){display:none}.vtabs-ph{display:flex;flex:1 1 140px}.vtabs-ph .select,.vtabs-ph .selbtn{width:100%}.vtabs-ph .selbtn{justify-content:space-between}}
`;
