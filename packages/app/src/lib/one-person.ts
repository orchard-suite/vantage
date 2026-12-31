/**
 * A person's own page is drawn from the Control room's model, kept from the
 * page before it (VAN-5048), so its name in the tab and its place in the
 * breadcrumb come from its address.
 */
import type { PageModel } from '../../../hub/src/web/app-page.ts';
import { HUB, personAtPath } from '../../../hub/src/web/admin-pane/paths.ts';

export function namedByPlace(model: PageModel, href: string): PageModel {
  if (model.view.kind !== 'hub') return model;
  const id = personAtPath(href.split(/[?#]/, 1)[0] ?? '');
  const name = id === undefined ? undefined : model.view.people.find((p) => p.id === id)?.name;
  if (!name) return model;
  const before = model.crumbs?.slice(0, -1) ?? [];
  return { ...model, title: name, crumbs: [...before, { label: model.title, href: HUB }, { label: name }] };
}
