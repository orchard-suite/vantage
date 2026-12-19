/**
 * Who reads and who acts in each room of the Control room (VAN-2034). Two
 * planes: the content plane is what workspaces hold, where an org reader
 * reads everything (VAN-3081); the control plane is the Control room,
 * where a person holds one system role on a ladder. Each role holds
 * everything the one before it holds. Only a Platform admin overrides
 * content: author in every workspace, ruling for an owner, View as,
 * restricted reads. A role on one plane gives nothing on the other.
 */
import type { Principal, SystemRole } from './auth/principal.ts';
import { forbidden, unauthorized } from './http.ts';

export type { SystemRole } from './auth/principal.ts';

/** The ladder, lowest first. */
export const SYSTEM_ROLES = ['reader', 'admin', 'platform'] as const satisfies readonly SystemRole[];

/** What each role reads as, to a person. */
export const ROLE_WORDS: Record<SystemRole, string> = { reader: 'System reader', admin: 'System admin', platform: 'Platform admin' };

/** The rooms the Control room's boxes open (VAN-5048): data is Data lifecycle, hub is Hub settings, friction is the hub's friction score (VAN-3196). */
export const ROOMS = ['people', 'keys', 'workspaces', 'organization', 'records', 'money', 'jobs', 'sprout', 'health', 'friction', 'data', 'connectors', 'changes', 'hub'] as const;
export type Room = (typeof ROOMS)[number];

export type Reach = 'read' | 'act';

/** The one table: for each room, the lowest role that reads it and the lowest that acts in it. */
export const ROOM_ROLES: Record<Room, Record<Reach, SystemRole>> = {
  people: { read: 'reader', act: 'admin' },
  workspaces: { read: 'reader', act: 'admin' },
  organization: { read: 'reader', act: 'admin' },
  records: { read: 'reader', act: 'admin' },
  money: { read: 'reader', act: 'admin' },
  jobs: { read: 'reader', act: 'admin' },
  health: { read: 'reader', act: 'admin' },
  friction: { read: 'reader', act: 'admin' },
  data: { read: 'reader', act: 'admin' },
  connectors: { read: 'reader', act: 'admin' },
  changes: { read: 'reader', act: 'admin' },
  hub: { read: 'reader', act: 'admin' },
  sprout: { read: 'reader', act: 'platform' },
  keys: { read: 'reader', act: 'platform' },
};

const RANK: Record<SystemRole, number> = { reader: 1, admin: 2, platform: 3 };

/** Whether a role holds at least another on the ladder. */
export const holds = (role: SystemRole | undefined, at: SystemRole): boolean => role !== undefined && RANK[role] >= RANK[at];

/** Whether the caller reads or acts in a room. A person viewed as by a Platform admin only reads (VAN-2019). */
export function can(p: Pick<Principal, 'system' | 'viewAs'>, room: Room, reach: Reach): boolean {
  if (reach === 'act' && p.viewAs) return false;
  return holds(p.system, ROOM_ROLES[room][reach]);
}

/** Throws 401 or 403 unless the caller reads or acts in the room. */
export function requireRoom(p: Principal | undefined, room: Room, reach: Reach): Principal {
  if (!p) throw unauthorized();
  if (!can(p, room, reach)) throw forbidden(`${reach === 'act' ? 'changing' : 'reading'} ${room} takes a ${ROLE_WORDS[ROOM_ROLES[room][reach]]}`);
  return p;
}

/** Whether the caller overrides content: a Platform admin, the one role that reaches past a workspace's own grants to change it. */
export const overrides = (p: Pick<Principal, 'system'>): boolean => p.system === 'platform';

/** Throws 401 or 403 unless the caller is a Platform admin. */
export function requirePlatform(p: Principal | undefined): Principal {
  if (!p) throw unauthorized();
  if (!overrides(p)) throw forbidden('Platform admin required');
  return p;
}

/** Whether the caller opens the Control room at all: any system role (VAN-2034). */
export const opensHub = (p: Pick<Principal, 'system'>): boolean => p.system !== undefined;

/**
 * The roles a caller may give or take away (VAN-2034 point 5): a System
 * admin grants System reader; a Platform admin grants every role, Org
 * reader among them. Nobody below a Platform admin changes a System admin
 * or a Platform admin, or grants content reach.
 */
export function grants(p: Pick<Principal, 'system'>): { readonly system: readonly SystemRole[]; readonly reader: boolean } {
  if (p.system === 'platform') return { system: SYSTEM_ROLES, reader: true };
  if (p.system === 'admin') return { system: ['reader'], reader: false };
  return { system: [], reader: false };
}

/** Whether the caller may change a person who holds `role` now: only a Platform admin changes a System admin or a Platform admin. */
export const changesPerson = (p: Pick<Principal, 'system'>, role: SystemRole | null | undefined): boolean => can(p, 'people', 'act') && (overrides(p) || !holds(role ?? undefined, 'admin'));
