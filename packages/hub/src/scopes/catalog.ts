/**
 * Fills the scope tree from the catalog. The catalog connector the setting
 * names reads the organization's kinds like any other entities: a parent
 * by its containment relation, a steward by the relation the setting
 * names per kind, and facets from one field. Each run that stores what it
 * read folds that connector's observed entities of those kinds into the
 * hub's copy, which no edit changes.
 */
import { dueChecks } from '../tracking/checks.ts';
import type { ObservedEntity, ObservedModel } from '@vantage/connectors';
import type { AppContext } from '../context.ts';
import { connectorIn, observedModel, type SourceRow } from '../sources/repo.ts';
import { workspaceBySlug } from '../authz.ts';
import { replaceScopes, type Scope } from './repo.ts';
import { scopeSetting, type CatalogSetting } from './setting.ts';
import { rebuildNow } from '../standards/publish.ts';
import { syncAccess } from './access.ts';
import { FACET_MAX } from '../decisions/types.ts';
import { namedTickets } from '../tracking/tickets.ts';
import { deliveryFor } from '../tracking/deployments.ts';
import { checksFor } from '../tracking/commit-check.ts';
import { shipsFor } from '../tracking/ship-waits.ts';
import { owesFullRead } from '../sources/mirror-once.ts';
import { unsavedPages } from '../sources/wiki-mirror.ts';
import { heardRead } from '../sources/mirror-heard.ts';
import { mirrorFields } from '../sources/mirror.ts';
import { owedFillOf } from '../sources/mirror-fill.ts';
import { addressesIn } from '../auth/people.ts';
import { learnGitIdentities } from './git-identities.ts';
import { managersInModel, placesInModel, replaceManagers, replacePlaces, replaceRoles, replaceTimeIds, rolesInModel, timeIdsInModel } from '../people/managers.ts';
import { groupPeopleInModel, replacePendingTeams } from '../people/group-members.ts';

/**
 * The kind of an observed entity among the kinds that are scopes: its
 * type, or the tag its connector gave it. Where the setting names a field
 * for that kind (`kindFrom`) and the entry's value there is one of the
 * kinds, the entry is that kind: a team at department level is a
 * department. Any other value leaves it the kind its type says.
 */
export function kindOf(e: Pick<ObservedEntity, 'tags' | 'type' | 'facts'>, setting: Pick<CatalogSetting, 'kinds'> & Partial<Pick<CatalogSetting, 'kindFrom'>>): string | undefined {
  const kind = setting.kinds.find((k) => k === e.type) ?? setting.kinds.find((k) => e.tags.includes(k));
  const field = kind === undefined ? undefined : setting.kindFrom?.[kind];
  const said = field === undefined ? undefined : e.facts[field];
  return typeof said === 'string' && setting.kinds.includes(said) ? said : kind;
}

function facetsOf(value: unknown): string[] {
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string' && v.trim() !== '').map((v) => v.trim());
  if (typeof value === 'string') return value.split(',').map((v) => v.trim()).filter(Boolean);
  return [];
}

/** A profile field's value as text: a string, a number or a yes or no, or a list of strings; anything else says nothing. */
function profileText(value: unknown): string | undefined {
  if (typeof value === 'string') return value.trim() || undefined;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (Array.isArray(value) && value.every((v) => typeof v === 'string')) return value.map((v) => v.trim()).filter(Boolean).join(', ') || undefined;
  return undefined;
}

/** The addresses a person's catalog entry lists in the fields the setting names, each once, in the order found. */
export function addressFacts(facts: Readonly<Record<string, unknown>> | undefined, fields: readonly string[]): string[] {
  if (!facts) return [];
  return addressesIn(fields.flatMap((f) => facetsOf(facts[f])));
}

/** The identity groups a scope's entry names, as the sign-in's groups claim names them: by the relation the setting gives its kind, each once, sorted. */
export function groupNamer(model: ObservedModel, setting: Partial<Pick<CatalogSetting, 'groups' | 'groupClaim'>>): (id: string, kind: string) => string[] {
  const relations = Object.values(model.relations).filter((r) => r.missingSince === undefined);
  const byId = new Map(Object.values(model.entities).filter((e) => e.missingSince === undefined).map((e) => [e.id, e]));
  const groupOf = (to: string): string | undefined => ((setting.groupClaim ?? 'name') === 'id' ? to.slice(to.indexOf(':') + 1) || undefined : byId.get(to)?.name);
  return (id, kind) => {
    const via = setting.groups?.[kind];
    if (via === undefined) return [];
    return [...new Set(relations.filter((r) => r.from === id && r.label === via).flatMap((r) => { const g = groupOf(r.to); return g === undefined ? [] : [g]; }))].sort();
  };
}

/** The scopes an observed model holds, by the setting: present entities of its kinds only, each with the profile fields its entry has. */
export function scopesFromCatalog(model: ObservedModel, setting: Pick<CatalogSetting, 'connector' | 'kinds' | 'steward' | 'facets' | 'addresses'> & Partial<Pick<CatalogSetting, 'groups' | 'groupClaim' | 'serves' | 'kindFrom'>>, fields: readonly string[]): Scope[] {
  const present = Object.values(model.entities).filter((e) => e.missingSince === undefined);
  const picked = present.flatMap((e) => {
    const kind = kindOf(e, setting);
    return kind ? [{ e, kind }] : [];
  });
  const ids = new Set(picked.map((x) => x.e.id));
  const byId = new Map(present.map((e) => [e.id, e]));
  const relations = Object.values(model.relations).filter((r) => r.missingSince === undefined);
  const groupsOf = groupNamer(model, setting);
  return picked.map(({ e, kind }): Scope => {
    const via = setting.steward[kind];
    const steward = via === undefined ? undefined : relations.find((r) => r.from === e.id && r.label === via)?.to;
    const stewardAddresses = steward === undefined ? [] : addressFacts(byId.get(steward)?.facts, setting.addresses);
    const stewardName = steward === undefined ? undefined : byId.get(steward)?.name?.trim() || undefined;
    const groups = groupsOf(e.id, kind);
    const servesVia = setting.serves?.[kind] ?? [];
    const serves = [...new Set(relations.filter((r) => r.from === e.id && r.label !== undefined && servesVia.includes(r.label) && ids.has(r.to) && r.to !== e.id).map((r) => r.to))].sort();
    const profile = Object.fromEntries([...fields].sort().flatMap((f) => {
      const v = profileText(e.facts[f]);
      return v === undefined ? [] : [[f, v]];
    }));
    const facets = facetsOf(e.facts[setting.facets]);
    const refused = facets.filter((f) => f.length > FACET_MAX);
    return {
      id: e.id,
      name: e.name,
      kind,
      ...(e.parent !== undefined && ids.has(e.parent) ? { parent: e.parent } : {}),
      ...(steward !== undefined ? { steward } : {}),
      ...(stewardAddresses.length ? { stewardAddresses } : {}),
      ...(stewardName && stewardName !== steward ? { stewardName } : {}),
      facets: facets.filter((f) => f.length <= FACET_MAX),
      ...(refused.length ? { refusedFacets: refused } : {}),
      ...(e.url !== undefined ? { url: e.url } : {}),
      profile,
      // The topics it hands out are the hub's governance, never the catalog's (VAN-3091).
      topics: {},
      ...(groups.length ? { groups } : {}),
      ...(serves.length ? { serves } : {}),
      // The ids the catalog knew it by before: what the hub kept under one follows it here (`moved.ts`).
      ...(e.formerly?.length ? { formerly: e.formerly } : {}),
    };
  });
}

/** The people's kind with every field the setting names for it, so a field named there is always read; the manager is a relation, which comes with the entry. */
function personFields({ kind, manager: _relation, ...fields }: NonNullable<CatalogSetting['people']>, addresses: readonly string[]): [string, string[]] {
  return [kind, [...addresses, ...Object.values(fields).filter((f) => f !== undefined)]];
}

/** The fields each scope kind's entries must carry for the tree: its facets and its profile. Undefined when `source` does not feed the tree. */
export async function treeFields(ctx: AppContext, source: SourceRow): Promise<Record<string, string[]> | undefined> {
  const setting = await scopeSetting(ctx.db, source.org_id);
  if (setting.source !== 'catalog') return undefined;
  const feeds = await catalogConnector(ctx, source.org_id, setting.catalog);
  if (feeds?.id !== source.id) return undefined;
  const people = setting.catalog.people ? [personFields(setting.catalog.people, setting.catalog.addresses)] : [];
  // The field that names an entry's kind is read with the rest, or a level could not be told.
  const kindFrom = setting.catalog.kindFrom;
  return Object.fromEntries([...setting.catalog.kinds.map((k): [string, string[]] => [k, [setting.catalog.facets, ...setting.profile, ...(kindFrom[k] !== undefined ? [kindFrom[k]] : [])]]), ...people]);
}

/**
 * The config a connector runs with: its own, widened to keep the fields
 * the tree reads when it feeds the tree, to read the tickets items wait
 * on or are proven by when it reads a tracker (VAN-3027), and to check
 * the commits people named as proof when it reads code (VAN-3037), and to
 * find the branches and deployments that carry its commits, where the
 * organization's kinds name them as evidence (VAN-3059), and to read
 * every ticket again when it writes a copy that owes a full read (VAN-3078),
 * to read again each page of a wiki its mirror could not save,
 * to read every tracker field its mirror's mapping names, to fill the fields
 * whose labels its mirror's items do not carry yet (mirror-fill.ts), and to read the
 * tickets its tracker's events named, alone or with the net (mirror-heard.ts),
 * to say where each commit stands whose release or pipeline an item waits on (ship-waits.ts),
 * and to call the named checks due on the items that wait on them (VAN-3063).
 */
export async function servedConfig(ctx: AppContext, source: SourceRow): Promise<unknown> {
  const connector = ctx.connectors.get(source.connector);
  const fields = connector?.keepFields ? await treeFields(ctx, source) : undefined;
  const tickets = connector?.readTickets ? await namedTickets(ctx.db, source.id) : [];
  const checks = connector?.checkCommits ? await checksFor(ctx.db, source.id) : { commits: [], verify: [] };
  const commits = checks.commits;
  const all = connector?.readAll ? await owesFullRead(ctx.db, source.id) : false;
  const again = connector?.readAgain ? await unsavedPages(ctx.db, source.id) : [];
  const named = connector?.readFields ? await mirrorFields(ctx.db, source.id) : [];
  const fill = connector?.fillFields ? await owedFillOf(ctx, source.id) : [];
  const heard = connector?.readKeys ? await heardRead(ctx.db, source.id) : undefined;
  const parsed = connector?.configSchema.safeParse(source.config);
  const delivery = connector?.withDelivery && connector.readsRepository && parsed?.success ? await deliveryFor(ctx.db, source, (r) => connector.readsRepository!(parsed.data, r)) : undefined;
  const calls = connector?.withChecks ? await dueChecks(ctx.db, source) : [];
  const ships = connector?.followCommits && connector.readsRepository && parsed?.success ? await shipsFor(ctx.db, source.org_id, (r) => connector.readsRepository!(parsed.data, r)) : [];
  if (!connector || (!fields && !tickets.length && !commits.length && !delivery && !all && !again.length && !named.length && !fill.length && !heard && !calls.length && !ships.length)) return source.config;
  if (!parsed?.success) return source.config;
  const kept = fields && connector.keepFields ? connector.keepFields(parsed.data, fields) : parsed.data;
  const read = tickets.length && connector.readTickets ? connector.readTickets(kept, tickets) : kept;
  const checked = commits.length && connector.checkCommits ? connector.checkCommits(read, commits, checks.verify) : read;
  const followed = ships.length && connector.followCommits ? connector.followCommits(checked, ships) : checked;
  const delivered = delivery && connector.withDelivery ? connector.withDelivery(followed, delivery) : followed;
  const fielded = named.length && connector.readFields ? connector.readFields(delivered, named) : delivered;
  const filling = fill.length && connector.fillFields ? connector.fillFields(fielded, fill) : fielded;
  const keyed = heard && connector.readKeys ? connector.readKeys(filling, heard.keys, heard.net) : filling;
  const called = calls.length && connector.withChecks ? connector.withChecks(keyed, calls) : keyed;
  const owed = again.length && connector.readAgain ? connector.readAgain(called, again) : called;
  return all && connector.readAll ? connector.readAll(owed) : owed;
}

/** The connector a catalog setting names, when it is there. */
export async function catalogConnector(ctx: AppContext, orgId: string, setting: CatalogSetting): Promise<SourceRow | undefined> {
  const [workspace, connector] = setting.connector.split('/') as [string, string];
  const ws = await workspaceBySlug(ctx.db, orgId, workspace);
  return ws ? connectorIn(ctx.db, ws.id, connector) : undefined;
}

/** Refills the organization's tree, and the git identities its people commit as, from its catalog connector; a no-op unless the setting names `only` (when given) as that connector. */
export async function fillFromCatalog(ctx: AppContext, orgId: string, only?: SourceRow): Promise<{ scopes: number } | undefined> {
  const setting = await scopeSetting(ctx.db, orgId);
  if (setting.source !== 'catalog') return undefined;
  const source = await catalogConnector(ctx, orgId, setting.catalog);
  if (!source || (only && only.id !== source.id)) return undefined;
  const model = (await observedModel(ctx.db, source.id)).model;
  const scopes = scopesFromCatalog(model, setting.catalog, setting.profile);
  // Each person's manager and time system id, read beside the tree (VAN-3094, VAN-3097).
  const people = setting.catalog.people;
  if (people) ctx.log.info('people.catalog.filled', { orgId, managers: await replaceManagers(ctx.db, orgId, managersInModel(model, people, setting.catalog.addresses)), timeIds: await replaceTimeIds(ctx.db, orgId, timeIdsInModel(model, people, setting.catalog.addresses)), roles: await replaceRoles(ctx.db, orgId, rolesInModel(model, people, setting.catalog.addresses)), places: await replacePlaces(ctx.db, orgId, placesInModel(model, people, setting.catalog.addresses, new Set(scopes.map((s) => s.id)))) });
  const counts = await replaceScopes(ctx.db, orgId, 'catalog', scopes, ctx.log);
  // A git identity a person's entry lists is an address of theirs, so their commits count for them (VAN-3098).
  const gits = await learnGitIdentities(ctx.db, orgId, model, setting.catalog);
  if (gits) ctx.log.info('scopes.catalog.git-identities', { orgId, learned: gits });
  const refused = scopes.flatMap((s) => (s.refusedFacets ?? []).map((f) => `${s.id}: ${f}`));
  ctx.log.info('scopes.catalog.filled', { orgId, source: setting.catalog.connector, scopes: scopes.length, ...counts, ...(refused.length ? { refusedFacets: refused, facetMax: FACET_MAX } : {}) });
  // A person who never signed in is in the groups the catalog lists them in, until their sign-in says.
  if (Object.keys(setting.catalog.members).length) ctx.log.info('people.catalog.groups', { orgId, ...(await replacePendingTeams(ctx.db, orgId, groupPeopleInModel(model, setting.catalog), ctx.log)) });
  if (counts.added || counts.changed || counts.removed || counts.moved) await rebuildNow(ctx, orgId, `connector:${source.id}`);
  // A team's group or a scope's place may have changed: who reads each workspace follows (VAN-2015).
  await syncAccess(ctx, orgId);
  return { scopes: scopes.length };
}
