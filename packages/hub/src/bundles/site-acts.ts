/**
 * A steward's acts on a bundle's public sites (VAN-3089), through the
 * bundle's verb, so the page, the MCP door, and the CLI do the same:
 * site shows each site's state, its holds, and its last sends; pull takes
 * a workspace, a document, or a page off every site at once and holds it
 * off; release lets it back; dark takes one site down to one page that
 * says so; back sends an earlier send again. Each is audited, and each
 * send runs on the worker as the site's publication.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { audit } from '../audit.ts';
import { badRequest, notFound } from '../http.ts';
import { enqueue } from '../worker/jobs.ts';
import { sitePublications, type PublicationRow } from '../publishing/repo.ts';
import { hold, holdsOf, release } from '../publishing/site-holds.ts';
import { manifestById, manifestsOf, type ManifestRow, type SiteAct } from '../publishing/site-manifest.ts';
import type { BundleRow } from './repo.ts';

export const SITE_VERBS = ['site', 'pull', 'release', 'dark', 'back'] as const;
export type SiteVerb = (typeof SITE_VERBS)[number];

export interface SiteActArgs {
  /** With pull and release: shop, shop/guide, or shop/guide/pages/x.md. */
  readonly address?: string | undefined;
  /** With dark and back: the site's publication id, when the bundle has more than one. */
  readonly site?: string | undefined;
  /** With back: the send to send again. */
  readonly manifest?: string | undefined;
}

const sitesOf = (ctx: AppContext, bundleId: string): Promise<PublicationRow[]> => sitePublications(ctx.db, bundleId);

/** One site's state, as its newest send left it. */
export interface SiteState {
  readonly pub: PublicationRow;
  readonly dark: boolean;
  readonly sends: readonly ManifestRow[];
}

export async function siteStates(ctx: AppContext, bundleId: string, sends = 10): Promise<SiteState[]> {
  const out: SiteState[] = [];
  for (const pub of await sitesOf(ctx, bundleId)) {
    const rows = await manifestsOf(ctx.db, pub.id, sends);
    out.push({ pub, dark: rows[0]?.act === 'dark', sends: rows });
  }
  return out;
}

const count = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

export const sendLine = (m: ManifestRow): string => `${m.id}  ${new Date(m.created_at).toISOString().slice(0, 16).replace('T', ' ')} UTC  ${m.act}  ${m.recipe ? `${count(m.recipe.documents.length, 'document')}, ` : ''}${count(m.files.length, 'file')}`;

export async function siteAct(ctx: AppContext, p: Principal, b: BundleRow, verb: SiteVerb, a: SiteActArgs, link: string): Promise<string> {
  const sites = await sitesOf(ctx, b.id);
  const named = `[${b.name}](${link})`;
  if (verb === 'site') return show(ctx, b, named);
  const queue = async (pub: PublicationRow, act: SiteAct, manifest?: string): Promise<string> =>
    (await enqueue(ctx.db, { orgId: b.org_id, kind: 'publication-run', payload: { publicationId: pub.id, trigger: act === 'publish' ? 'release' : act, act, who: p.userId, ...(manifest ? { manifest } : {}) } })) ?? 'queued';
  const record = (what: string, details: Record<string, unknown>): Promise<void> => audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: `bundle.site.${what}`, surface: p.surface, target: `bundle:${b.id}`, details });
  switch (verb) {
    case 'pull': {
      if (!a.address) throw badRequest('pull names what to take off: a workspace, a document, or a page (shop/guide/pages/x.md)');
      const kept = await hold(ctx.db, b, a.address, p.userId);
      for (const s of sites) await queue(s, 'pull');
      await record('pull', { address: kept, sites: sites.map((s) => s.id) });
      return `pulled ${kept} off ${sites.length ? `the ${sites.length === 1 ? 'site' : `${sites.length} sites`} of ${named} now` : `${named}; it has no site yet`}; it stays off until a steward releases it`;
    }
    case 'release': {
      if (!a.address) throw badRequest('release names what a pull holds; site lists them');
      if (!(await release(ctx.db, b.id, a.address))) throw notFound(`a hold on ${a.address}; site lists them`);
      for (const s of sites) await queue(s, 'publish');
      await record('release', { address: a.address, sites: sites.map((s) => s.id) });
      return `released ${a.address}; the next send of ${named}, queued now, carries it again`;
    }
    case 'dark':
    case 'back': {
      const pub = one(sites, a.site, b.slug);
      if (verb === 'back' && a.manifest && !(await manifestById(ctx.db, pub.id, a.manifest))) throw notFound(`send ${a.manifest} of ${pub.name}; site lists them`);
      await queue(pub, verb, a.manifest);
      await record(verb, { publicationId: pub.id, ...(a.manifest ? { manifest: a.manifest } : {}) });
      return verb === 'dark'
        ? `${pub.name} goes dark now: one page says it is down, and no send goes out until back lights it`
        : `${pub.name} goes back now to ${a.manifest ? `send ${a.manifest}` : 'the send before its last'}, less what is held; on-save sends start again after it`;
    }
  }
  return verb satisfies never;
}

function one(sites: readonly PublicationRow[], id: string | undefined, slug: string): PublicationRow {
  if (!sites.length) throw notFound(`a site of ${slug}; publish it as a site first`);
  if (id) {
    const s = sites.find((x) => x.id === id);
    if (!s) throw notFound(`site ${id} of ${slug}; site lists them`);
    return s;
  }
  if (sites.length > 1) throw badRequest(`${slug} has ${sites.length} sites; name one with site (site lists them)`);
  return sites[0]!;
}

async function show(ctx: AppContext, b: BundleRow, named: string): Promise<string> {
  const states = await siteStates(ctx, b.id);
  const holds = await holdsOf(ctx.db, b.id);
  if (!states.length) return `${named} has no site; a steward publishes it with formats [site] and audience public`;
  const lines = [`sites of ${named}:`];
  for (const s of states) {
    lines.push('', `${s.pub.id}  ${s.pub.name}  ${s.pub.site?.url ?? ''}  ${s.dark ? 'DARK' : s.sends.length ? 'live' : 'never sent'}  last run: ${s.pub.last_run ? `${s.pub.last_run.status} at ${s.pub.last_run.at}${s.pub.last_run.error ? `: ${s.pub.last_run.error}` : ''}` : 'never'}`);
    if (s.sends.length) lines.push('  sends, newest first (back takes one):', ...s.sends.map((m) => `    ${sendLine(m)}`));
  }
  lines.push('', holds.length ? 'held off every site (release lets one back):' : 'nothing is held off', ...holds.map((h) => `  ${h.address}  since ${new Date(h.at).toISOString().slice(0, 10)}`));
  return lines.join('\n');
}
