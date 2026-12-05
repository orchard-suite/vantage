/**
 * One person in the admin console, at /admin/people/:id, as a model the
 * app draws: what they own and what it holds, every other workspace they
 * can open with the role and the grant that lets them in, and their rights
 * on the hub (admin, reader, team workspaces, restricted area, disabled),
 * which an admin changes here through the admin API.
 */
import type { AdminMembership, AdminPerson, AdminWorkspace } from './admin-data.ts';
import type { AdminCall } from './admin-flows.ts';
import { plural } from './library.ts';
import { bytes, diskWhole, personPills, wsAdminHref, wsRows, wsTone, type DiskWhole, type Pill, type WsRow } from './admin-view.ts';
import { dayOf } from '../day.ts';

export interface AdminPersonModel {
  readonly id: string;
  readonly name: string;
  /** Their email, or the name their face is drawn from. */
  readonly who: string;
  readonly email?: string;
  readonly since: string;
  readonly pills: readonly Pill[];
  /** The reader themselves: no View as, and none of the rights they could lock themselves out with. */
  readonly self: boolean;
  /** View as them, while they are enabled and not the reader. */
  readonly viewAs: boolean;
  readonly calls: readonly AdminCall[];
  readonly sum: string;
  readonly disk?: DiskWhole;
  readonly owned: readonly WsRow[];
  readonly memberships: readonly { readonly slug: string; readonly href: string; readonly name: string; readonly tone: string; readonly sub: string; readonly role: 'author' | 'viewer'; readonly via: string; readonly diagrams: string }[];
}

function calls(p: AdminPerson, self: boolean, granted: boolean): AdminCall[] {
  const url = `/api/v1/admin/users/${encodeURIComponent(p.id)}`;
  const area: AdminCall[] = p.disabled
    ? []
    : [
        {
          label: p.area ? 'Turn off restricted area' : 'Turn on restricted area',
          method: 'PATCH',
          url,
          body: { area: !p.area },
          confirm: p.area ? `Turn off ${self ? 'your' : `${p.name}'s`} restricted area? It is archived whole, and turning it on again brings it back.` : `Give ${self ? 'yourself' : p.name} a restricted area? A hidden space only they open: no admin's reach, no search, and no agent list shows it, and nothing in it leaves the hub.`,
        },
      ];
  if (self) return area;
  return [
    ...area,
    ...(granted && !p.admin ? [{ label: p.workspaceCreator ? 'Stop team workspaces' : 'Let make team workspaces', method: 'PATCH', url, body: { workspaceCreator: !p.workspaceCreator } }] : []),
    { label: p.admin ? 'Remove admin' : 'Make admin', method: 'PATCH', url, body: { admin: !p.admin }, ...(p.admin ? {} : { confirm: `Make ${p.name} an org admin? They can open and change every workspace.` }) },
    ...(p.admin ? [] : [{ label: p.reader ? 'Remove org reader' : 'Make org reader', method: 'PATCH', url, body: { reader: !p.reader }, ...(p.reader ? {} : { confirm: `Make ${p.name} an org reader? They can open every workspace as a viewer and change nothing there.` }) }]),
    { label: p.disabled ? 'Enable' : 'Disable', method: 'PATCH', url, body: { disabled: !p.disabled }, tone: p.disabled ? 'primary' : 'ghost', ...(p.disabled ? {} : { confirm: `Disable ${p.name}? Their tokens and guest links stop working, and their personal space passes to you.` }) },
  ];
}

export function adminPersonModel(o: { readonly me: string; readonly granted: boolean; readonly person: AdminPerson; readonly owned: readonly AdminWorkspace[]; readonly memberships: readonly AdminMembership[] }, now = Date.now()): AdminPersonModel {
  const p = o.person;
  const self = p.id === o.me;
  return {
    id: p.id,
    name: p.name,
    who: p.email ?? p.name,
    ...(p.email ? { email: p.email } : {}),
    since: `First signed in ${dayOf(p.createdAt)}`,
    pills: personPills(p, o.granted, { admin: 'Org admin', reader: 'Org reader' }),
    self,
    viewAs: !self && !p.disabled,
    calls: calls(p, self, o.granted),
    sum: `Owns ${plural(p.owns, 'workspace')} holding ${bytes(p.bytes)} and ${plural(p.diagrams, 'diagram')}. Made ${plural(p.made, 'diagram')} anywhere. Can open ${plural(p.memberOf, 'other workspace')}.`,
    ...(p.bytes ? { disk: diskWhole(p.disk, p.bytes) } : {}),
    owned: wsRows(o.owned, now, { owner: false }),
    memberships: o.memberships.map((m) => ({
      slug: m.workspace.slug,
      href: wsAdminHref(m.workspace.slug),
      name: m.workspace.name,
      tone: wsTone(m.workspace),
      sub: m.workspace.kind === 'personal' ? `Personal space of ${m.workspace.owner ?? 'someone no longer here'}` : `Owned by ${m.workspace.owner ?? 'nobody'}`,
      role: m.role,
      via: m.via,
      diagrams: plural(m.workspace.diagrams, 'diagram'),
    })),
  };
}
