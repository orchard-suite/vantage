/**
 * One person in the admin console, at /admin/people/:id, as a model the
 * app draws: what they own and what it holds, every other workspace they
 * can open with the role and the grant that lets them in, and their rights
 * on the hub (system role, org reader, team workspaces, restricted area,
 * the listener on their machines, disabled). Whoever acts in the People room changes them here through the
 * admin API, as far as the roles table lets them (VAN-2034).
 */
import { whoOf, type Who } from '../auth/address.ts';
import type { AdminMembership, AdminPerson, AdminWorkspace } from './admin-data.ts';
import type { AdminCall } from './admin-flows.ts';
import { plural } from './library.ts';
import { bytes, diskWhole, personPills, wsAdminHref, wsRows, wsTone, type DiskWhole, type Pill, type WsRow } from './admin-view.ts';
import { dayOf } from '../day.ts';
import { changesPerson, grants, ROLE_WORDS, type SystemRole } from '../roles.ts';

export interface AdminPersonModel {
  readonly id: string;
  readonly name: string;
  /** Who their face draws. */
  readonly who: Who;
  readonly email?: string;
  readonly since: string;
  readonly pills: readonly Pill[];
  /** The reader themselves: no View as, and none of the rights they could lock themselves out with. */
  readonly self: boolean;
  /** View as them, while they are enabled and not the reader. */
  readonly viewAs: boolean;
  readonly calls: readonly AdminCall[];
  /** What their spaces hold and what they made, where there is any. */
  readonly holds: string;
  readonly sum: string;
  readonly disk?: DiskWhole;
  readonly owned: readonly WsRow[];
  readonly memberships: readonly { readonly slug: string; readonly href: string; readonly name: string; readonly tone: string; readonly sub: string; readonly role: 'author' | 'viewer'; readonly via: string; readonly diagrams: string }[];
}

function calls(p: AdminPerson, self: boolean, granted: boolean, caller: SystemRole | undefined, strands: boolean): AdminCall[] {
  const url = `/api/v1/admin/users/${encodeURIComponent(p.id)}`;
  const as = caller ? { system: caller } : {};
  if (!changesPerson(as, p.system)) return [];
  const may = grants(as);
  const area: AdminCall[] = p.disabled || !may.reader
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
  const listener: AdminCall[] = p.disabled
    ? []
    : [
        {
          label: p.listenerOff ? 'Turn their listener on' : 'Turn their listener off',
          method: 'PATCH',
          url,
          body: { listener: p.listenerOff },
          ...(p.listenerOff ? {} : { confirm: `Turn off the listener on ${self ? 'your' : `${p.name}'s`} machines? A session that waits on an answer then goes on only when ${self ? 'you go' : 'they go'} back to it by hand.` }),
        },
      ];
  if (self) return [...area, ...listener];
  return [
    ...area,
    ...listener,
    ...(granted && p.system !== 'platform' ? [{ label: p.workspaceCreator ? 'Stop team spaces' : 'Let make team spaces', method: 'PATCH', url, body: { workspaceCreator: !p.workspaceCreator } }] : []),
    ...may.system.map((r): AdminCall => (p.system === r ? { label: `Remove ${ROLE_WORDS[r]}`, method: 'PATCH', url, body: { system: null } } : { label: `Make ${ROLE_WORDS[r]}`, method: 'PATCH', url, body: { system: r }, confirm: `Make ${p.name} a ${ROLE_WORDS[r]}? ${ROLE_DOES[r]}` })),
    ...(may.reader && p.system !== 'platform' ? [{ label: p.reader ? 'Remove Org reader' : 'Make Org reader', method: 'PATCH', url, body: { reader: !p.reader }, ...(p.reader ? {} : { confirm: `Make ${p.name} an Org reader? They can open every space as a viewer and change nothing there.` }) }] : []),
    { label: p.disabled ? 'Enable' : 'Disable', method: 'PATCH', url, body: { disabled: !p.disabled }, tone: p.disabled ? 'primary' : 'ghost', ...(p.disabled ? {} : { confirm: `Disable ${p.name}? Their tokens and guest links stop working, and ${may.reader ? 'their personal space passes to you' : 'their personal space waits for a Platform admin to take it'}.` }) },
    ...(p.disabled && strands && may.reader ? [{ label: 'Take their personal space', method: 'PATCH', url, body: { disabled: true }, confirm: `Take ${p.name}'s personal space? It passes to you, with what it holds.` }] : []),
  ];
}

/** What each role does, in the words a confirm reads. */
const ROLE_DOES: Record<SystemRole, string> = {
  reader: 'They can read every room of the Control room and change nothing there.',
  admin: 'They can run every room of the Control room but Sprout and Keys, which they read.',
  platform: 'They can open and change every space and every room of the Control room.',
};

export function adminPersonModel(o: { readonly me: string; readonly caller: SystemRole | undefined; readonly granted: boolean; readonly person: AdminPerson; readonly owned: readonly AdminWorkspace[]; readonly memberships: readonly AdminMembership[] }, now = Date.now()): AdminPersonModel {
  const p = o.person;
  const self = p.id === o.me;
  return {
    id: p.id,
    name: p.name,
    who: whoOf(p.email, p.name),
    ...(p.email ? { email: p.email } : {}),
    since: `First signed in ${dayOf(p.createdAt)}`,
    pills: personPills(p, o.granted),
    self,
    viewAs: !self && !p.disabled,
    calls: calls(p, self, o.granted, o.caller, o.owned.some((w) => w.kind === 'personal')),
    holds: [p.bytes || p.diagrams ? `Their spaces hold ${bytes(p.bytes)} and ${plural(p.diagrams, 'diagram')}.` : '', p.made ? `They made ${plural(p.made, 'diagram')}.` : ''].filter(Boolean).join(' '),
    sum: [p.owns ? `Owns ${plural(p.owns, 'space')}${p.bytes || p.diagrams ? ` holding ${bytes(p.bytes)} and ${plural(p.diagrams, 'diagram')}` : ''}.` : '', p.made ? `Made ${plural(p.made, 'diagram')}.` : ''].filter(Boolean).join(' '),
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
