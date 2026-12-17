/**
 * One verb for bundles (VAN-3049): the Library's list, one bundle with its
 * members, make or change one, add and take out members, publish an
 * edition, and join, ask, follow, or leave; and a steward's acts on its
 * public sites (site-acts.ts). The MCP tool, the REST routes, the page,
 * and the CLI all call it, and every answer names things by their links.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { audit } from '../audit.ts';
import { badRequest, forbidden, notFound } from '../http.ts';
import { namedReaders } from '../access/narrowing.ts';
import { FOLDER_SEP, folderPaths, foldersOf } from '../documents/folders.ts';
import { addMembers, bundleBySlug, listedInLibrary, membersOf, readableBundles, removeMembers, resolveMember, saveBundle, stewards, type Audience, type BundleRow, type MemberName, type MemberRow, type Person } from './repo.ts';
import { publishEdition } from './editions.ts';
import { notifyBundle } from './notify.ts';
import { sharedItems, type SharedItem } from './items.ts';
import { DASHBOARDS } from '../dashboards/model.ts';
import { SITE_VERBS, siteAct, type SiteActArgs } from './site-acts.ts';

export const ACTS = ['list', 'show', 'save', 'add', 'remove', 'delete', 'edition', 'export', 'join', 'ask', 'follow', 'leave', ...SITE_VERBS] as const;
export type Act = (typeof ACTS)[number];

export interface BundleArgs extends SiteActArgs {
  readonly act: Act;
  readonly bundle?: string | undefined;
  readonly name?: string | undefined;
  readonly description?: string | undefined;
  readonly summary?: string | undefined;
  /** Emails, or team:<slug>. */
  readonly stewards?: readonly string[] | undefined;
  /** org, public, emails, team:<slug>, or scope:<id>. */
  readonly audience?: readonly string[] | undefined;
  /** The Library lists it to the organization, to browse and ask to read. */
  readonly listed?: boolean | undefined;
  readonly members?: readonly MemberName[] | undefined;
  /** With edition, ask, or join: words for the history or the stewards. */
  readonly note?: string | undefined;
  /** With export: an edition's number, for its frozen copy. */
  readonly edition?: number | undefined;
}

export async function bundleVerb(ctx: AppContext, p: Principal, a: BundleArgs): Promise<string> {
  if (a.act === 'list') return library(ctx, p);
  if (!a.bundle) throw badRequest(`${a.act} names a bundle by its slug`);
  if (a.act === 'save') return save(ctx, p, a.bundle, a);
  const b = await bundleBySlug(ctx.db, p.orgId, a.bundle);
  if (!b) throw notFound(`bundle ${a.bundle}`);
  const steward = stewards(b, p);
  const reads = steward || (await readableBundles(ctx.db, p)).has(b.id);
  const link = bundleLink(ctx, b);
  switch (a.act) {
    case 'show':
      if (!reads && !listedInLibrary(b)) throw notFound(`bundle ${a.bundle}`);
      return show(ctx, p, b, reads);
    case 'add': {
      if (!steward) throw forbidden(`only a steward of ${b.slug} changes its members`);
      if (!a.members?.length) throw badRequest('add names its members');
      const resolved = [];
      for (const m of a.members) resolved.push(await resolveMember(ctx, p, m));
      const n = await addMembers(ctx, p, b, resolved);
      return `added ${n} to [${b.name}](${link}); its readers read them now`;
    }
    case 'remove': {
      if (!steward) throw forbidden(`only a steward of ${b.slug} changes its members`);
      if (!a.members?.length) throw badRequest('remove names its members as show lists them');
      const named = new Set(a.members.map(memberKey));
      const held = await memberAddresses(ctx, b);
      const gone = held.filter((m) => named.has(m.address)).map((m) => m.row);
      if (gone.length < named.size) throw notFound(`a member that ${b.slug} does not hold; show lists them`);
      const n = await removeMembers(ctx, p, b, gone);
      return `took ${n} out of [${b.name}](${link}); its readers lost them at once`;
    }
    case 'delete': {
      if (!steward) throw forbidden(`only a steward of ${b.slug} deletes it`);
      await ctx.db.transaction(async (tx) => {
        await tx.query('delete from bundles where id = $1', [b.id]);
        await tx.query("update things set deleted_at = now() where id = $1 and kind = 'bundle'", [b.id]);
        await audit(tx, ctx.log, { orgId: p.orgId, who: p.userId, what: 'bundle.delete', surface: p.surface, target: `bundle:${b.id}`, details: { slug: b.slug } });
      });
      return `deleted ${b.slug}; what it held stays where it lives`;
    }
    case 'edition': {
      if (!steward) throw forbidden(`only a steward of ${b.slug} publishes an edition`);
      const e = await publishEdition(ctx, p, b, a.note ?? '');
      return `published edition ${e.edition} of [${b.name}](${link}): ${e.documents} documents as they stand now`;
    }
    case 'export': {
      if (!reads) throw notFound(`bundle ${a.bundle}`);
      const url = new URL(`/api/v1/bundles/${encodeURIComponent(b.slug)}/archive`, ctx.config.PUBLIC_URL);
      if (a.edition !== undefined) url.searchParams.set('edition', String(a.edition));
      return `the archive of [${b.name}](${link})${a.edition !== undefined ? `, edition ${a.edition}` : ''}, as you read it: ${url.toString()} (a zip; fetch it with your token)`;
    }
    case 'join':
    case 'ask':
    case 'follow':
    case 'leave':
      return people(ctx, p, b, a.act, reads, a.note ?? '');
    case 'site':
    case 'pull':
    case 'release':
    case 'dark':
    case 'back':
      if (!steward) throw forbidden(`only a steward of ${b.slug} acts on its sites`);
      return siteAct(ctx, p, b, a.act, a, link);
  }
  return a.act satisfies never;
}

export const bundleLink = (ctx: AppContext, b: Pick<BundleRow, 'slug'>): string => new URL(`/bundles/${encodeURIComponent(b.slug)}`, ctx.config.PUBLIC_URL).toString();

const itemLink = (ctx: AppContext, i: SharedItem): string => new URL(`/w/${encodeURIComponent(i.workspace)}/work/${encodeURIComponent(i.key)}`, ctx.config.PUBLIC_URL).toString();


const memberKey = (m: MemberName): string => (m.bundle !== undefined ? `bundle:${m.bundle}` : m.query !== undefined ? `query:${m.query.trim()}` : m.folder !== undefined ? `${m.address} folder ${m.folder}` : (m.address ?? ''));

/** Each member as show lists it and remove takes it. */
export async function memberAddresses(ctx: AppContext, b: BundleRow): Promise<{ address: string; row: MemberRow }[]> {
  const rows = await membersOf(ctx.db, b.id);
  const out: { address: string; row: MemberRow }[] = [];
  for (const r of rows) out.push({ address: await addressOfMember(ctx, r), row: r });
  return out;
}

async function addressOfMember(ctx: AppContext, r: MemberRow): Promise<string> {
  const one = async <T extends object>(sql: string, args: unknown[]): Promise<T | undefined> => (await ctx.db.query<T>(sql, args))[0];
  switch (r.kind) {
    case 'query':
      return `query:${r.target}`;
    case 'bundle':
      return `bundle:${(await one<{ slug: string }>('select slug from bundles where id = $1', [r.target]))?.slug ?? r.target}`;
    case 'workspace':
      return (await one<{ slug: string }>('select slug from workspaces where id = $1', [r.target]))?.slug ?? r.target;
    case 'folder': {
      const ws = await one<{ slug: string }>('select slug from workspaces where id = $1', [r.workspace_id]);
      const names = folderPaths(await foldersOf(ctx.db, r.workspace_id ?? '')).get(r.target) ?? ['?'];
      return `${ws?.slug ?? '?'} folder ${names.join(FOLDER_SEP)}`;
    }
    case 'document':
      return (await one<{ a: string }>("select w.slug || '/' || d.slug as a from documents d join workspaces w on w.id = d.workspace_id where d.id = $1", [r.target]))?.a ?? r.target;
    case 'dashboard':
      return `${(await one<{ slug: string }>('select slug from workspaces where id = $1', [r.workspace_id]))?.slug ?? '?'}/${DASHBOARDS}/${r.target}`;
    case 'page':
      return (await one<{ a: string }>("select w.slug || '/' || d.slug || '/' || t.name as a from things t join documents d on d.id = t.home_id join workspaces w on w.id = d.workspace_id where t.id = $1", [r.target]))?.a ?? r.target;
  }
}

async function save(ctx: AppContext, p: Principal, slug: string, a: BundleArgs): Promise<string> {
  const existing = await bundleBySlug(ctx.db, p.orgId, slug);
  if (existing && !stewards(existing, p)) throw forbidden(`only a steward of ${slug} changes it`);
  const name = a.name ?? existing?.name;
  if (!name) throw badRequest('a new bundle names itself: name');
  const b = await saveBundle(ctx, p, existing, {
    slug,
    name,
    description: a.description ?? existing?.description ?? '',
    summary: a.summary ?? existing?.summary ?? '',
    stewards: a.stewards ? ((await namedReaders(ctx.db, p.orgId, a.stewards)) as Person[]) : (existing?.stewards ?? []),
    audience: a.audience ? await audienceOf(ctx, p, a.audience) : (existing?.audience ?? []),
    listed: a.listed ?? existing?.listed ?? false,
  });
  const added = a.members?.length ? await addMembers(ctx, p, b, await Promise.all(a.members.map((m) => resolveMember(ctx, p, m)))) : 0;
  return `${existing ? 'saved' : 'made'} [${b.name}](${bundleLink(ctx, b)})${added ? `, with ${added} new ${added === 1 ? 'member' : 'members'}` : ''}; show lists who reads it and what it holds`;
}

export async function audienceOf(ctx: AppContext, p: Principal, names: readonly string[]): Promise<Audience[]> {
  const out: Audience[] = [];
  for (const raw of names) {
    const n = raw.trim();
    if (n === 'org' || n === 'public') out.push({ kind: n });
    else if (n.startsWith('scope:')) {
      const id = n.slice(6);
      if (!(await ctx.db.query('select 1 as x from scopes where org_id = $1 and id = $2', [p.orgId, id])).length) throw notFound(`scope ${id}`);
      out.push({ kind: 'scope', id });
    } else out.push(...((await namedReaders(ctx.db, p.orgId, [n])) as Person[]));
  }
  return out;
}

async function library(ctx: AppContext, p: Principal): Promise<string> {
  const reads = await readableBundles(ctx.db, p);
  const rows = await ctx.db.query<BundleRow & { mine: string[] }>(
    `select b.*, coalesce(array_agg(bp.kind) filter (where bp.kind is not null), '{}') as mine
       from bundles b left join bundle_people bp on bp.bundle_id = b.id and bp.user_id = $2
      where b.org_id = $1 group by b.id order by b.name`,
    [p.orgId, p.userId],
  );
  const shown = rows.filter((b) => reads.has(b.id) || listedInLibrary(b) || stewards(b, p));
  if (!shown.length) return 'no bundles yet; save one to share chosen knowledge outside its spaces';
  return shown
    .map((b) => {
      const state = stewards(b, p) ? 'you steward it' : reads.has(b.id) ? (b.mine.includes('joined') ? 'joined' : 'you may read it') : b.mine.includes('asked') ? 'asked' : 'ask its stewards';
      return `[${b.name}](${bundleLink(ctx, b)})  ${b.slug}  ${state}${b.audience.some((x) => x.kind === 'public') ? '  public' : ''}\n  ${b.summary || b.description || 'no description'}`;
    })
    .join('\n');
}

async function show(ctx: AppContext, p: Principal, b: BundleRow, reads: boolean): Promise<string> {
  const lines = [`[${b.name}](${bundleLink(ctx, b)})  ${b.slug}`, b.description || 'no description', `for agents: ${b.summary || 'none'}`];
  const who = async (xs: readonly (Person | Audience)[]): Promise<string> => (await Promise.all(xs.map((x) => personName(ctx, x)))).join(', ') || 'no one';
  lines.push(`stewards: ${await who(b.stewards)}`, `audience: ${await who(b.audience)}`);
  if (!reads) return [...lines, '', 'you are not in its audience; ask its stewards to join'].join('\n');
  const members = await memberAddresses(ctx, b);
  lines.push('', `members (${members.length}); each reads live where it lives:`);
  for (const m of members) {
    lines.push(`  ${m.address}`);
    if (m.row.kind !== 'query') continue;
    const shared = await sharedItems(ctx, { bundleId: b.id, query: m.row.target }, 20);
    for (const i of shared.items) lines.push(`    [${i.key}](${itemLink(ctx, i)}) ${i.title}`);
    if (shared.total > shared.items.length) lines.push(`    and ${shared.total - shared.items.length} more; vantage_read any of them by key`);
  }
  const editions = await ctx.db.query<{ edition: number; note: string; published_at: Date }>('select edition, note, published_at from bundle_editions where bundle_id = $1 order by edition desc limit 5', [b.id]);
  if (editions.length) lines.push('', 'editions:', ...editions.map((e) => `  ${e.edition}  ${new Date(e.published_at).toISOString().slice(0, 10)}  ${e.note}`));
  if (stewards(b, p)) {
    const asked = await ctx.db.query<{ email: string; note: string }>("select u.email, bp.note from bundle_people bp join users u on u.id = bp.user_id where bp.bundle_id = $1 and bp.kind = 'asked'", [b.id]);
    if (asked.length) lines.push('', 'asked to join:', ...asked.map((x) => `  ${x.email}${x.note ? `: ${x.note}` : ''}`));
  }
  return lines.join('\n');
}

async function personName(ctx: AppContext, x: Person | Audience): Promise<string> {
  if (x.kind === 'org' || x.kind === 'public') return x.kind === 'org' ? 'the organization' : 'the public';
  if (x.kind === 'scope') return `scope ${x.id}`;
  if (x.kind === 'team') return `team ${(await ctx.db.query<{ slug: string }>('select slug from teams where id = $1', [x.id]))[0]?.slug ?? x.id}`;
  return (await ctx.db.query<{ email: string }>('select email from users where id = $1', [x.id]))[0]?.email ?? x.id;
}

async function people(ctx: AppContext, p: Principal, b: BundleRow, act: 'join' | 'ask' | 'follow' | 'leave', reads: boolean, note: string): Promise<string> {
  const link = `[${b.name}](${bundleLink(ctx, b)})`;
  if (act === 'leave') {
    await ctx.db.query("delete from bundle_people where bundle_id = $1 and user_id = $2 and kind in ('joined', 'subscribed')", [b.id, p.userId]);
    return `left ${link}; it no longer shows in your home or search`;
  }
  // Outside its audience, a bundle the Library does not list is not there.
  if (!reads && !listedInLibrary(b) && !stewards(b, p)) throw notFound(`bundle ${b.slug}`);
  if (act === 'join' && !reads) act = 'ask';
  if (act === 'follow' && !reads) throw forbidden(`you are not in the audience of ${b.slug}; ask its stewards first`);
  const kind = act === 'join' ? 'joined' : act === 'ask' ? 'asked' : 'subscribed';
  await ctx.db.query('insert into bundle_people (bundle_id, user_id, kind, note) values ($1, $2, $3, $4) on conflict (bundle_id, user_id, kind) do update set note = excluded.note, at = now()', [b.id, p.userId, kind, note]);
  if (kind === 'joined') await ctx.db.query("insert into bundle_people (bundle_id, user_id, kind) values ($1, $2, 'subscribed') on conflict do nothing", [b.id, p.userId]);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: `bundle.${kind}`, surface: p.surface, target: `bundle:${b.id}`, details: {} });
  if (kind === 'asked') await tellStewards(ctx, p, b, note);
  return kind === 'joined' ? `joined ${link}; its members show in your home and search, and you hear what changes` : kind === 'asked' ? `asked the stewards of ${link} to let you in` : `you hear what changes in ${link}`;
}

async function tellStewards(ctx: AppContext, p: Principal, b: BundleRow, note: string): Promise<void> {
  await notifyBundle(ctx, b, { to: 'stewards', title: `${p.subject} asks to read ${b.name}`, text: note || 'Add them to its audience, or say no.' });
}
