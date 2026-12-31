/**
 * The head of an admin page that has others beside it (VAN-5075 point 6):
 * the pages a line of the menu holds, or a page of Sprout's section and
 * each part of it that is changed whole on a page of its own. They are
 * tabs, so none is a step below another, and a tab that says the page's
 * name is its title, so the name is not said twice.
 */
import type { ReactNode } from 'react';
import { isTabbed, SPROUT_TABS, sproutHref, type SproutTabbed, type SproutUnder } from '../../../hub/src/web/sprout-paths.ts';
import type { ViewTab } from '../../../hub/src/web/view-tabs.ts';
import { tabsAt } from '../../../hub/src/web/settings-model.ts';
import { usePhone } from '../frame/page-bar.ts';
import { AboutPop, MenuButton } from '../kit/controls.tsx';
import { PageHeader, QuietTitle } from '../kit/marks.tsx';
import { useHere } from '../lib/router.ts';

/** Where the tabs of a page's own section lead; an act that leads there too is not drawn beside them. */
export const tabHrefs = (at: string | undefined): ReadonlySet<string> => {
  const of = at?.split('/')[0] ?? '';
  return new Set(isTabbed(of) ? SPROUT_TABS[of].map(([page]) => sproutHref(page)) : []);
};

interface Head {
  readonly title: string;
  readonly about?: ReactNode;
  readonly facts?: string;
  readonly lead?: ReactNode;
  readonly actions?: ReactNode;
}

/** `inBar` is a page whose tabs a phone's own list of admin pages holds, so the page draws no list of them there. */
export function TabHead({ tabs, inBar = false, name, title, about, facts, lead, actions }: Head & { readonly inBar?: boolean; readonly tabs: readonly { readonly label: string; readonly href: string; readonly on: boolean }[] | undefined; readonly name?: string }) {
  const phone = usePhone();
  const head = { title, ...(about ? { about } : {}), ...(facts ? { sub: [facts] } : {}), ...(lead ? { lead } : {}) };
  if (!tabs) return <PageHeader {...head} {...(actions ? { actions } : {})} />;
  const called = name ?? tabs[0]!.label;
  const on = tabs.find((t) => t.on)?.label ?? called;
  if (phone && inBar) return <PageHeader {...head} bar={on} {...(actions ? { actions } : {})} />;
  if (phone)
    return (
      <PageHeader
        {...head}
        bar
        actions={
          <>
            <MenuButton label={`View: ${on}`} ariaLabel={called} align="left" items={tabs.map((t) => ({ label: `View: ${t.label}`, href: t.href }))} />
            {actions}
          </>
        }
      />
    );
  const says = title === called || tabs.some((t) => t.on && t.label === title);
  const row = (
    <nav className="st-tabs" aria-label={called}>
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
    <>
      <header className="st-tabhead">
        <QuietTitle title={title} />
        {row}
        {actions ? <div className="pacts">{actions}</div> : null}
      </header>
      {facts ? <p className="mut">{facts}</p> : null}
    </>
  );
}

/** The head of a page of Sprout's section: the pages of its line of the menu, or its own parts, as tabs. */
export function SproutHead({ at, ...head }: Head & { readonly at: SproutTabbed | SproutUnder | undefined }) {
  const line = tabsAt(useHere());
  const of = at?.split('/')[0] ?? '';
  return at && isTabbed(of) ? <TabHead {...head} tabs={SPROUT_TABS[of].map(([page, label]) => ({ label, href: sproutHref(page), on: page === at }))} /> : <TabHead {...head} tabs={line} inBar />;
}

/** The head of Hub settings: its parts, and the badges beside them. */
export function HubSettingsHead({ tabs, about, inBar }: { readonly tabs: readonly ViewTab[]; readonly about?: ReactNode; readonly inBar?: boolean }) {
  return <TabHead name="Hub settings" title="Hub settings" about={about} tabs={tabs.map((t) => ({ label: t.label, href: t.href, on: t.current === true }))} {...(inBar ? { inBar } : {})} />;
}
