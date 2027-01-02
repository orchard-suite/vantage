/**
 * The shared facts themselves (VAN-3123 point 4), each read whole for an
 * organization and held under its sets' numbers (held.ts): the people and
 * their addresses, the teams and who is in each, the spaces, their grants,
 * the scope tree with its governance, and the kinds. A reader that knows
 * only an id looks in its request's organization, and reads the row itself
 * when the id is not there.
 */
import type { Db } from '../db/db.ts';
import type { WorkspaceRow } from '../authz.ts';
import type { KindRow } from '../tracking/kinds.ts';
import { currentWork } from '../load/work.ts';
import { shared } from './held.ts';
import { normalAddress, userWho, type Who } from '../auth/address.ts';

/**
 * The organization the request acts in, once its caller is known, for a
 * reader to look an id up in what its process holds. Work that is no
 * request (a job, a pass) holds nothing, so it has none: a lookup there
 * reads its one row, never a whole set to find it.
 */
export const requestOrg = (): string | undefined => {
  const work = currentWork();
  return work?.loader && work.holding ? work.org : undefined;
};

export interface HeldPerson {
  readonly id: string;
  readonly email: string | null;
  readonly displayName: string | null;
  readonly subject: string;
  readonly disabled: boolean;
  readonly pending: boolean;
  readonly photo: string | null;
  /** They may make a team space where only some people may (TEAM_WORKSPACES). */
  readonly makesSpaces: boolean;
}

export interface People {
  /** Everybody of the organization, once each: what a page that lists or counts people reads. A customer known by their mail alone is in `byId` and not here. */
  readonly everyone: readonly HeldPerson[];
  /** Who an id names. A placeholder's id, once its person came, names that person, so what was written under it reads as them. */
  readonly byId: ReadonlyMap<string, HeldPerson>;
  /** Every address with its person, in address order. */
  readonly addresses: readonly { readonly address: string; readonly userId: string }[];
  readonly byAddress: ReadonlyMap<string, string>;
}

/** The organization's people and every address each is known by. */
export function people(db: Db, orgId: string): Promise<People> {
  return shared(db, orgId, ['people'], 'people', async () => {
    const [users, addresses] = await Promise.all([
      db.query<{ id: string; email: string | null; display_name: string | null; subject: string; disabled: boolean; pending: boolean; outside: boolean; photo: string | null; can_create_workspaces: boolean; merged_into: string | null }>(
        'select id, email, display_name, subject, disabled_at is not null as disabled, pending_since is not null as pending, outside, photo, can_create_workspaces, merged_into from users where org_id = $1',
        [orgId],
      ),
      db.query<{ address: string; user_id: string }>('select address, user_id from person_addresses where org_id = $1 order by address', [orgId]),
    ]);
    const named = users.flatMap((u): (HeldPerson & { readonly outside: boolean })[] => (u.merged_into ? [] : [{ outside: u.outside, id: u.id, email: u.email, displayName: u.display_name, subject: u.subject, disabled: u.disabled, pending: u.pending, photo: u.photo, makesSpaces: u.can_create_workspaces }]));
    const byId = new Map<string, HeldPerson>(named.map(({ outside: _, ...u }) => [u.id, u]));
    const everyone = named.flatMap((u) => (u.outside ? [] : [byId.get(u.id)!]));
    for (const u of users) if (u.merged_into && byId.has(u.merged_into)) byId.set(u.id, byId.get(u.merged_into)!);
    const all = addresses.map((a) => ({ address: a.address, userId: a.user_id }));
    return { everyone, byId, addresses: all, byAddress: new Map(all.map((a) => [a.address, a.userId])) };
  });
}

/** Every mail address each person is known by, by their id, the one their account goes by first: another system may know them by any of them (VAN-3024). */
export function mailOf(all: People): ReadonlyMap<string, readonly string[]> {
  const out = new Map(all.everyone.map((u) => [u.id, new Set<string>(normalAddress(u.email) ? [normalAddress(u.email)!] : [])]));
  for (const a of all.addresses) if (normalAddress(a.address)) out.get(a.userId)?.add(a.address);
  return new Map([...out].map(([id, set]) => [id, [...set]]));
}

/** Whose an address is: anyone's who is known by it, else the account that goes by it. */
export const personAt = (all: People, address: string): HeldPerson | undefined =>
  all.byId.get(all.byAddress.get(address.toLowerCase()) ?? '') ?? all.everyone.find((u) => u.email?.toLowerCase() === address.toLowerCase());

/** Who a name written on a record or a page is: a person by their address, or the one person here who goes by that name; else only the words, as two people with one name are. */
export function whoNamed(all: People): (raw: string) => Who {
  const byName = new Map<string, HeldPerson | null>();
  for (const x of all.everyone) {
    const name = x.displayName?.trim().toLowerCase();
    if (name && !x.disabled) byName.set(name, byName.has(name) ? null : x);
  }
  return (raw) => {
    const x = byName.get(raw.trim().toLowerCase());
    return normalAddress(raw) ?? userWho(x?.id, raw);
  };
}

/** How a page names a person by id: their address, else their name, else their sign-in subject. */
export const labelOf = (p: HeldPerson, lower = true): string => (p.email !== null ? (lower ? p.email.toLowerCase() : p.email) : (p.displayName ?? p.subject));

export interface HeldTeam {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly externalGroup: string | null;
}

export interface Teams {
  readonly byId: ReadonlyMap<string, HeldTeam>;
  readonly bySlug: ReadonlyMap<string, string>;
  /** The teams each person is in. */
  readonly ofPerson: ReadonlyMap<string, readonly string[]>;
}

/** The organization's teams and who is in each. */
export function teams(db: Db, orgId: string): Promise<Teams> {
  return shared(db, orgId, ['teams'], 'teams', async () => {
    const [rows, members] = await Promise.all([
      db.query<{ id: string; slug: string; name: string; external_group: string | null }>('select id, slug, name, external_group from teams where org_id = $1', [orgId]),
      db.query<{ team_id: string; user_id: string }>('select team_id, user_id from team_members where org_id = $1 order by team_id', [orgId]),
    ]);
    const ofPerson = new Map<string, string[]>();
    for (const m of members) ofPerson.set(m.user_id, [...(ofPerson.get(m.user_id) ?? []), m.team_id]);
    return {
      byId: new Map(rows.map((t) => [t.id, { id: t.id, slug: t.slug, name: t.name, externalGroup: t.external_group }])),
      bySlug: new Map(rows.map((t) => [t.slug, t.id])),
      ofPerson,
    };
  });
}

export interface Spaces {
  /** Every space, live or not, by kind (team before personal) and then name, as the database sorts them; each row as `select *` reads it. */
  readonly rows: readonly WorkspaceRow[];
  readonly byId: ReadonlyMap<string, WorkspaceRow>;
  readonly bySlug: ReadonlyMap<string, WorkspaceRow>;
  /** The spaces a tracker mirrors now. */
  readonly mirrored: ReadonlySet<string>;
  /** Each space that mirrors a tracker, or did: what it mirrors and whether it still does. */
  readonly mirrors: ReadonlyMap<string, HeldMirror>;
}

export interface HeldMirror {
  readonly tracker: string;
  readonly site: string;
  readonly project: string;
  readonly live: boolean;
  /** Of the things its team uses in the tracker, how many come across, and how many there are; null until the move report is kept. */
  readonly uses_across: number | null;
  readonly uses_total: number | null;
}

/** Every space of the organization, and which a tracker mirrors now. */
export function spaces(db: Db, orgId: string): Promise<Spaces> {
  return shared(db, orgId, ['spaces'], 'spaces', async () => {
    const [rows, mirrors] = await Promise.all([
      db.query<WorkspaceRow>('select * from workspaces where org_id = $1 order by kind desc, name', [orgId]),
      db.query<HeldMirror & { workspace_id: string }>('select workspace_id, tracker, site, project, live, uses_across, uses_total from workspace_mirrors where org_id = $1', [orgId]),
    ]);
    return {
      rows,
      byId: new Map(rows.map((w) => [w.id, w])),
      bySlug: new Map(rows.map((w) => [w.slug, w])),
      mirrored: new Set(mirrors.filter((m) => m.live).map((m) => m.workspace_id)),
      mirrors: new Map(mirrors.map((m) => [m.workspace_id, { tracker: m.tracker, site: m.site, project: m.project, live: m.live, uses_across: m.uses_across, uses_total: m.uses_total }])),
    };
  });
}

export interface HeldGrant {
  readonly workspace_id: string;
  readonly role: 'viewer' | 'author';
  readonly subject_kind: 'user' | 'team' | 'org';
  readonly subject_id: string;
  /** It may start builders in the space (VAN-2045); only an author's own grant, or a team's, holds it. */
  readonly starts: boolean;
}

/** Every grant of the organization's spaces, by space. */
export function grants(db: Db, orgId: string): Promise<ReadonlyMap<string, readonly HeldGrant[]>> {
  return shared(db, orgId, ['access'], 'grants', async () => {
    const out = new Map<string, HeldGrant[]>();
    for (const g of await db.query<HeldGrant>('select workspace_id, role, subject_kind, subject_id, starts from grants where org_id = $1', [orgId])) out.set(g.workspace_id, [...(out.get(g.workspace_id) ?? []), g]);
    return out;
  });
}

export interface Kinds {
  /** Every kind, by address. */
  readonly rows: readonly KindRow[];
  readonly byId: ReadonlyMap<string, KindRow>;
}

/** Every kind of the organization. */
export function kinds(db: Db, orgId: string): Promise<Kinds> {
  return shared(db, orgId, ['kinds'], 'kinds', async () => {
    const rows = await db.query<KindRow>('select * from item_kinds where org_id = $1 order by address', [orgId]);
    return { rows, byId: new Map(rows.map((k) => [k.id, k])) };
  });
}

/** Where a document is, by its id: its space's slug and its own. A page that links a kind's own file asks it on every load. */
export function documentHome(db: Db, orgId: string, id: string | null): Promise<{ readonly ws: string; readonly slug: string } | undefined> {
  return shared(db, orgId, ['documents', 'spaces'], `document home\n${id ?? ''}`, async () => (await db.query<{ ws: string; slug: string }>('select w.slug as ws, d.slug from documents d join workspaces w on w.id = d.workspace_id where d.id = $1', [id]))[0]);
}
