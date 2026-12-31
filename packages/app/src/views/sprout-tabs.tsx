/**
 * The head of a page of Sprout's section. A page whose parts are changed
 * whole on pages of their own (VAN-5075 point 6) has them as tabs: the page,
 * then each part, so none is a step below another. A tab that says the
 * page's name is its title, so the name is not said twice.
 */
import type { ReactNode } from 'react';
import { isTabbed, SPROUT_TABS, sproutHref, type SproutTabbed, type SproutUnder } from '../../../hub/src/web/sprout-paths.ts';
import { usePhone } from '../frame/page-bar.ts';
import { AboutPop, MenuButton } from '../kit/controls.tsx';
import { PageHeader, QuietTitle } from '../kit/marks.tsx';

/** Where the tabs of a page's own section lead; an act that leads there too is not drawn beside them. */
export const tabHrefs = (at: string | undefined): ReadonlySet<string> => {
  const of = at?.split('/')[0] ?? '';
  return new Set(isTabbed(of) ? SPROUT_TABS[of].map(([page]) => sproutHref(page)) : []);
};

export function SproutHead({ at, title, about, facts, lead, actions }: { readonly at: SproutTabbed | SproutUnder | undefined; readonly title: string; readonly about?: ReactNode; readonly facts?: string; readonly lead?: ReactNode; readonly actions?: ReactNode }) {
  const phone = usePhone();
  const of = at?.split('/')[0] ?? '';
  const head = { title, ...(about ? { about } : {}), ...(facts ? { sub: [facts] } : {}), ...(lead ? { lead } : {}) };
  if (!at || !isTabbed(of)) return <PageHeader {...head} {...(actions ? { actions } : {})} />;
  const tabs = SPROUT_TABS[of].map(([page, label]) => ({ label, href: sproutHref(page), on: page === at }));
  const name = tabs[0]!.label;
  if (phone)
    return (
      <PageHeader
        {...head}
        bar
        actions={
          <>
            <MenuButton label={`View: ${tabs.find((t) => t.on)?.label ?? name}`} ariaLabel={name} align="left" items={tabs.map((t) => ({ label: `View: ${t.label}`, href: t.href }))} />
            {actions}
          </>
        }
      />
    );
  const says = tabs.some((t) => t.on && t.label === title);
  const row = (
    <nav className="st-tabs" aria-label={name}>
      {tabs.map((t) => (
        <span key={t.href}>
          <a href={t.href} {...(t.on ? { 'aria-current': 'page' as const } : {})}>
            {t.label}
          </a>
          {t.on && says && about ? <AboutPop>{about}</AboutPop> : null}
        </span>
      ))}
    </nav>
  );
  if (!says)
    return (
      <>
        {row}
        <PageHeader {...head} {...(actions ? { actions } : {})} />
      </>
    );
  return (
    <header className="st-tabhead">
      <QuietTitle title={title} />
      {row}
      {actions ? <div className="pacts">{actions}</div> : null}
    </header>
  );
}
