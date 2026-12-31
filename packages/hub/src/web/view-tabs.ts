/**
 * View tabs (GRAMMAR.md): the views of one thing as a row of quiet links,
 * the current one pressed, a rule before a group that is not a view of the
 * same rows (Analytics, Lifecycle). The app draws them
 * (`app/src/kit/view-tabs.tsx`); this is their model and their look.
 */
import type { IconName } from './icons.ts';

export interface ViewTab {
  readonly label: string;
  readonly href: string;
  readonly icon?: IconName;
  readonly current?: boolean;
  /** A rule before this tab: it starts another group. */
  readonly sep?: boolean;
  /** The view it names, for a page that remembers the pick. */
  readonly view?: string;
  /** Where it comes from, said quietly after its label: the space a shared dashboard is from. */
  readonly from?: string;
}

export const VIEW_TABS_CSS = `
.vtabs-at{min-width:0}
.vtabs{display:flex;gap:2px;flex-wrap:wrap}
.vtab{height:28px;padding:0 9px;border-radius:var(--r-s);display:inline-flex;align-items:center;gap:6px;color:var(--muted);font:var(--w-medium) var(--fs-s) var(--font);text-decoration:none;white-space:nowrap}
.vtab:hover{background:var(--hover);color:var(--ink)}
.vtab[aria-current=page]{background:var(--press);color:var(--ink)}
.vtab.sep{margin-left:8px;position:relative}
/* A long name, such as a dashboard's, ends early so one tab never crowds out the rest; the page it opens names it whole. */
.vtab-t{max-width:26ch;overflow:hidden;text-overflow:ellipsis}
.vtab small{font-weight:400;font-size:var(--fs-xs);color:var(--muted)}
.vtab.sep::before{content:"";position:absolute;left:-6px;top:6px;bottom:6px;width:1px;background:var(--line2)}
.vtabs>.select .selbtn{border:0;background:none;box-shadow:none;padding:0 8px;color:inherit}
.vtabs>.select .selbtn>svg{display:none}
.vtabs-ph{display:none}
@container main (max-width:1000px){.vtab>svg{display:none}.vtab{padding:0 8px}}
@media (max-width:640px){.vtabs{display:none}.vtabs-at:not(:has(.vtabs-ph)){display:none}.vtabs-ph{display:flex;flex:1 1 140px}.vtabs-ph .select,.vtabs-ph .selbtn{width:100%}.vtabs-ph .selbtn{justify-content:space-between}}
`;
