/**
 * Where the scope tree comes from, a setting of the organization
 * (VAN-3017): the hub, where authors keep it, or the catalog, where the
 * catalog connector named here reads the organization's own kinds and the
 * hub keeps a copy no edit changes.
 */
import { z } from 'zod';
import type { Db } from '../db/db.ts';
import { orgSetting, setOrgSetting } from '../org-settings.ts';

/** The core kinds of an organization's tree in the catalog, the default of what a catalog fill reads. */
export const CORE_KINDS = ['organization', 'department', 'team', 'program'] as const;

export const CatalogSettingSchema = z
  .object({
    connector: z.string().regex(/^[^/\s]+\/[^/\s]+$/, 'a connector is workspace/connector, such as platform/catalog').describe('The catalog connector that reads the tree, as workspace/connector'),
    kinds: z.array(z.string().min(1)).min(1).default([...CORE_KINDS]).describe("The kinds that are scopes, in the estate's own words"),
    kindFrom: z.record(z.string(), z.string().min(1)).default({}).describe("Kind to the field of its entries that names their kind, such as { team: level }: where one catalog kind holds several of the estate's levels, an entry whose field holds one of the kinds is that kind, and any other entry keeps its own"),
    steward: z.record(z.string(), z.string().min(1)).default({}).describe('Kind to the relation that names its steward, such as { team: lead }'),
    facets: z.string().min(1).default('facets').describe("The field that holds a scope's facets"),
    addresses: z.array(z.string().min(1)).default(['email', 'emails']).describe("The fields of a steward's own catalog entry that list the addresses they are known by, read when the catalog connector reads that entry (VAN-3024)"),
    gitIdentities: z.array(z.string().min(1)).default(['git']).describe("The fields of a person's catalog entry that list the emails they commit as (VAN-3098): each becomes an address of whoever holds an address the entry lists, so their commits count for them"),
    groups: z.record(z.string(), z.string().min(1)).default({}).describe("Kind to the relation that names its identity group, such as { team: group }: the group its people sign in with"),
    groupClaim: z.enum(['name', 'id']).default('name').describe("What the sign-in's groups claim carries for a group: its name (the group's entity must be read too) or the id in its catalog key"),
    members: z.record(z.string(), z.string().min(1)).default({}).describe("Kind to the relation that lists the people in its group, such as { team: people }: the groups a person who never signed in is in, until their first sign-in says"),
    serves: z.record(z.string(), z.array(z.string().min(1))).default({}).describe('Kind to the relations that name the scopes it works for beside its parent, such as { team: [develops, tests] }'),
    people: z
      .object({
        kind: z.string().min(1).describe("The catalog's kind for people, such as person; their entries list their addresses in the fields addresses names"),
        manager: z.string().min(1).optional().describe("The relation from a person to their manager, such as manager: who sees that person's numbers (VAN-3094)"),
        timeId: z.string().min(1).optional().describe("The field that holds a person's id in the time system, such as payroll_id (VAN-3097)"),
        role: z.string().min(1).optional().describe("The field that says what a person does, such as title, which their profile shows"),
        team: z.string().min(1).optional().describe("The field, or the relation, that names a person's team, which their profile shows; a relation to a scope also says whose AI spend theirs is"),
        office: z.string().min(1).optional().describe("The field that says where a person works, such as office, which their profile shows"),
      })
      .strict()
      .optional()
      .describe('How the catalog names people, read on each fill'),
  })
  .strict();

export type CatalogSetting = z.output<typeof CatalogSettingSchema>;

/** The profile fields a scope carries when the estate names none. */
export const DEFAULT_PROFILE = ['description'] as const;

export const ProfileFieldsSchema = z
  .array(z.string().regex(/^[a-z][a-z0-9_]*$/, 'a profile field is lower case: letters, digits, underscore, such as north_star'))
  .max(20)
  .refine((xs) => new Set(xs).size === xs.length, 'each profile field is named once')
  .describe("The fields of a scope's catalog entry that are its profile");

/**
 * Who reads a workspace, from the tree. With it, the hub keeps each team
 * workspace's grants from the tree's groups; without it, grants are only
 * the ones people set by hand.
 */
export const AccessSettingSchema = z
  .object({
    viewers: z.array(z.string().min(1)).default([]).describe("Kinds above a space's owner whose whole subtree reads it, such as [department]"),
    programs: z.array(z.string().min(1)).default([]).describe('Kinds that are programs, such as [program]: their people read a space only through the program it serves, never as its owner or its department'),
  })
  .strict();

export type AccessSetting = z.output<typeof AccessSettingSchema>;

/** The kinds of scope that get a home workspace, such as [department] (VAN-3093). */
export const HomesSchema = z.array(z.string().min(1)).max(20).describe('The kinds of scope that get a home space with a front page every signed-in person reads, such as [department]');

export type ScopeSetting = ({ readonly source: 'hub' } | { readonly source: 'catalog'; readonly catalog: CatalogSetting }) & { readonly profile: readonly string[]; readonly access?: AccessSetting; readonly homes?: readonly string[] };

const profile = ProfileFieldsSchema.default([...DEFAULT_PROFILE]);
const access = AccessSettingSchema.optional();
const homes = HomesSchema.optional();
const StoredSchema = z.union([z.object({ source: z.literal('hub'), profile, access, homes }).strict(), z.object({ source: z.literal('catalog'), catalog: CatalogSettingSchema, profile, access, homes }).strict()]);

const KEY = 'scopes';

/** The organization's setting; an organization that never chose keeps its tree in the hub. */
export async function scopeSetting(db: Db, orgId: string): Promise<ScopeSetting> {
  const stored = await orgSetting(db, orgId, KEY);
  const parsed = StoredSchema.safeParse(stored);
  if (!parsed.success) return { source: 'hub', profile: [...DEFAULT_PROFILE] };
  const { access, homes: kinds, ...rest } = parsed.data;
  return { ...rest, ...(access ? { access } : {}), ...(kinds?.length ? { homes: kinds } : {}) };
}

export async function setScopeSetting(db: Db, orgId: string, setting: ScopeSetting): Promise<void> {
  await setOrgSetting(db, orgId, KEY, setting);
}
