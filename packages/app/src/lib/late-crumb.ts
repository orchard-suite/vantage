/**
 * The last step of a page's breadcrumb, when the page learns its better name
 * after it opened: a ticket's customer, which another system says. The name
 * holds for the page that said it and goes with it.
 */
import { useEffect, useSyncExternalStore } from 'react';
import type { Crumb, PageModel } from '../../../hub/src/web/app-page.ts';

let said: Crumb | undefined;
const heard = new Set<() => void>();
const say = (c: Crumb | undefined): void => {
  said = c;
  for (const f of heard) f();
};

/** The open page's last step, named now; nothing while it is not known. */
export function useLateCrumb(label: string | undefined, href: string | undefined): void {
  useEffect(() => {
    if (!label) return;
    say({ label, ...(href ? { href } : {}) });
    return () => say(undefined);
  }, [label, href]);
}

const listen = (f: () => void): (() => void) => {
  heard.add(f);
  return () => void heard.delete(f);
};

/** A page's model with the last step it learned. */
export function useNamedCrumb(model: PageModel | undefined): PageModel | undefined {
  const late = useSyncExternalStore(listen, () => said);
  return model && late && model.crumbs?.length ? { ...model, crumbs: [...model.crumbs.slice(0, -1), late] } : model;
}
