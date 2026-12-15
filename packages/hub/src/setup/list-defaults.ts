/**
 * A list's default display for everyone as setup (VAN-5017, VAN-3179): it
 * breaks when the kind loses a field it groups by, lays swimlanes by, or
 * shows on its cards. A default is never opened on its own, so it is never
 * unused.
 */
import { placeOf, SpaceDisplaysSchema, VIEWS } from '../prefs/display.ts';
import { viewHref } from '../web/work-head.ts';
import { fieldOf, takenFrom, type Broken, type SetupReader } from './readers.ts';

export const listDefaultsReader: SetupReader = {
  what: 'list default',
  async breaks(_db, save) {
    const taken = takenFrom(save.before, save.after).labels;
    if (!taken.length) return [];
    const displays = SpaceDisplaysSchema.safeParse(save.space.settings['displays'] ?? {});
    const at = displays.success ? displays.data[placeOf(save.space.slug, save.kind.address)] : undefined;
    const out: Broken[] = [];
    for (const view of VIEWS) {
      const d = at?.views?.[view];
      if (!d) continue;
      const named = [d.group, d.lanes, ...(d.props ?? [])].map(fieldOf).filter((f): f is string => !!f && taken.includes(f));
      if (named.length) out.push({ what: 'list default', name: `the ${view} everyone opens`, href: viewHref(save.space, save.kind.address, view), kind: save.kind.address, why: `it shows field ${[...new Set(named)].join(', ')}` });
    }
    return out;
  },
};
