/** The tabs over a page of Sprout's whose parts are changed whole on pages of their own (VAN-5075 point 6): the page, then each part, so none is a step below another. */
import { isTabbed, SPROUT_TABS, sproutHref, type SproutTabbed, type SproutUnder } from '../../../hub/src/web/sprout-paths.ts';

export function SproutTabs({ at }: { readonly at: SproutTabbed | SproutUnder }) {
  const of = at.split('/')[0]!;
  if (!isTabbed(of)) return null;
  return (
    <nav className="st-tabs" aria-label={SPROUT_TABS[of][0][1]}>
      {SPROUT_TABS[of].map(([page, label]) => (
        <a key={page} href={sproutHref(page)} {...(page === at ? { 'aria-current': 'page' as const } : {})}>
          {label}
        </a>
      ))}
    </nav>
  );
}
