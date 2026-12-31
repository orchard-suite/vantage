/**
 * How a workspace is set up as a mirror (VAN-3076): its source, the switch
 * that cuts it over, the owner's read-only switch, and the sister it sits
 * under. Only the workspace's owner and Platform admins change any of them, and
 * a lock never stops them: they decide the lock. The same people steer the
 * mirror's own connector behind its lock: switch it on or off, set its
 * schedule, and run it now; nothing else of it changes while it is live.
 * A cut-over workspace mirrors again only when nothing but its mirror's
 * connector ever wrote an item there (VAN-3078).
 */
import type { z } from 'zod';
import { takeOverDesk } from './sources/mirror-desk.ts';
import { ConfluenceMirrorConfigSchema, JiraSourceSchema, YoutrackSourceSchema } from '@vantage/connectors';
import type { AppContext } from './context.ts';
import type { Principal } from './auth/principal.ts';
import { audit } from './audit.ts';
import { isWorkspaceOwner, lockText, requireWorkspace, workspaceLock, type AccessibleWorkspace } from './authz.ts';
import { badRequest, forbidden, HttpError } from './http.ts';
import { maybe } from './db/db.ts';
import { kindNamed, type KindRow } from './tracking/kinds.ts';
import { parseMapping, type Mapping } from './tracking/import-map.ts';
import { inKindTerms } from './tracking/import-kinds.ts';
import { connectorBySlug } from './tracking/tickets.ts';
import { mirrorOfWorkspace, type MirrorRow } from './sources/mirror.ts';
import { plannedFold, startFold } from './sources/mirror-fold.ts';
import { foldText, type FoldPlan } from './sources/fold-plan.ts';
import { declareMirrorLabels, STANDARD_LABELS, withStandardLabels } from './sources/mirror-kind.ts';
import { parseWikiMapping } from './sources/wiki-map.ts';
import { isWiki, trackerName } from './tracking/mirrored.ts';
import { wikiFacts, wikiLines } from './sources/wiki-mirror.ts';
import { connectorChanged, connectorIn, type SourceRow } from './sources/repo.ts';
import type { ConnectorInput } from './sources/save.ts';
import { setMembers, type Member } from './workspace-members.ts';
import { archiveWorkspace } from './workspace-lifecycle.ts';
import { leadsText, setLeads } from './leads.ts';
import { setStarters, startersText } from './starters-give.ts';
import { ownerText, transferOwner } from './workspace-owner.ts';
import { whoOf } from './decisions/write.ts';
import { once } from './load/loader.ts';
import { heldSpacesOf, workspaceById } from './workspace-by-id.ts';

/** The connector kind a Jira mirror runs. */
export const JIRA_MIRROR = 'jira-mirror';
/** The connector kind a Confluence mirror runs (VAN-3202). */
export const CONFLUENCE_MIRROR = 'confluence-mirror';
/** The connector kind a YouTrack mirror runs. */
export const YOUTRACK_MIRROR = 'youtrack-mirror';
/** What each mirror's connector reads, and the shape of its settings. */
const MIRRORS: Readonly<Record<string, { readonly tracker: MirrorRow['tracker']; readonly settings: z.ZodType }>> = {
  [JIRA_MIRROR]: { tracker: 'jira', settings: JiraSourceSchema },
  [YOUTRACK_MIRROR]: { tracker: 'youtrack', settings: YoutrackSourceSchema },
  [CONFLUENCE_MIRROR]: { tracker: 'confluence', settings: ConfluenceMirrorConfigSchema },
};
const READERS = `${JIRA_MIRROR}, ${YOUTRACK_MIRROR}, or ${CONFLUENCE_MIRROR}`;

async function owned(ctx: AppContext, p: Principal, slug: string): Promise<AccessibleWorkspace> {
  const ws = await requireWorkspace(ctx.db, p, slug, 'viewer', { over: 'membership' });
  if (!isWorkspaceOwner(p, ws)) throw forbidden(`only the owner of ${ws.slug} or a Platform admin sets up its mirror, its read-only switch, and its sister`);
  return ws;
}

const say = (ctx: AppContext, p: Principal, what: string, ws: AccessibleWorkspace, details: Record<string, unknown>): Promise<void> =>
  audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what, surface: p.surface, target: `workspace:${ws.id}`, details });

export interface MirrorInput {
  /** The slug of a jira-mirror, youtrack-mirror, or confluence-mirror connector in the workspace. */
  readonly connector: string;
  /** The prefix of the kind, in the workspace, its tickets become; a Confluence mirror whose mapping makes no item needs none. */
  readonly kind?: string | undefined;
  /** The import's mapping file, as YAML; for a Confluence mirror, the rules that make template pages items (`sources/wiki-map.ts`). */
  readonly mapping: string;
  /** The native workspace it sits under. */
  readonly sister?: string | undefined;
  /** A copy rather than a mirror (VAN-3078): once its connector has read every ticket and sent every file, the hub cuts it over, and with archive archives it. */
  readonly once?: 'cut' | 'archive' | undefined;
}

/** The first item write in the workspace by anyone but the mirror's own connector, oldest first, or a document someone saved; none means only the mirror ever wrote there. */
async function otherWrite(ctx: AppContext, workspaceId: string, sourceId: string | null, cutAt: Date | null): Promise<{ key: string; type: string; actor: string; at: Date } | undefined> {
  // A mirror saves its pages as a worker, and the space takes no other save while it is live: a save since the cut is a person's or an agent's.
  const doc = cutAt
    ? await maybe<{ key: string; type: string; actor: string; at: Date }>(
        ctx.db,
        `select d.slug as key, 'saved' as type, v.created_at as at, coalesce(u.display_name, u.subject, v.author_user_id, 'someone') as actor
           from versions v join documents d on d.id = v.document_id left join users u on u.id = v.author_user_id
          where d.workspace_id = $1 and v.surface <> 'worker' and v.created_at > $2 order by v.created_at limit 1`,
        [workspaceId, cutAt],
      )
    : undefined;
  if (doc) return doc;
  return maybe(
    ctx.db,
    `select i.key, e.type, e.at, coalesce(u.display_name, u.subject, e.actor_id, 'someone') as actor
       from items i cross join lateral (select * from item_events x where x.item_id = i.id and x.actor_id is distinct from $2 order by x.position limit 1) e left join users u on u.id = e.actor_id
      where i.workspace_id = $1 order by e.position limit 1`,
    [workspaceId, sourceId ? `connector:${sourceId}` : null],
  );
}

/** A mirror as it was set up, and each label it declared on its kinds, as `SHOP: tags (text)`. */
export interface MirrorStarted {
  readonly mirror: MirrorRow;
  readonly declared: readonly string[];
}

/**
 * Makes the workspace a live mirror of the project its connector reads; from now on only that connector writes it.
 * Each label the mapping fills that a kind it places tickets into lacks is declared on that kind first, since the
 * lock keeps everyone else from adding it. A cut-over workspace is armed again only when no item there was ever made
 * or changed by anyone but its mirror's connector (VAN-3078). A mirror armed again, or put again with another mapping
 * or kind, owes a full read (`read_all`): its next run reads every ticket, meets each item it wrote by the ticket's
 * key, gives it what the mapping now says, and sends every file still owed. A new mapping or kind starts the list of
 * what the mapping could not place again (VAN-3090).
 */
export async function startMirror(ctx: AppContext, p: Principal, slug: string, input: MirrorInput): Promise<MirrorStarted> {
  const ws = await owned(ctx, p, slug);
  const before = await mirrorOfWorkspace(ctx.db, ws.id);
  if (before?.folding_at) throw new HttpError(409, `${ws.slug} is moving into its team's space; it copies nothing until that ends`);
  const rearm = before !== undefined && !before.live;
  if (rearm) {
    const w = await otherWrite(ctx, ws.id, before.source_id, before.cut_at);
    if (w) throw new HttpError(409, `${ws.slug} was cut over on ${before.cut_at?.toISOString().slice(0, 10)} and ${w.actor} wrote ${w.key} there (${w.type}, ${w.at.toISOString().slice(0, 10)}); a cut-over space someone else wrote takes writes and never mirrors again`);
  }
  const found = await connectorBySlug(ctx.db, ws.id, input.connector);
  if (!found) throw badRequest(`${ws.slug} has no connector ${input.connector}; make a ${READERS} connector there first`);
  const reads = MIRRORS[found.connector];
  if (!reads) throw badRequest(`${input.connector} is a ${found.connector} connector; a mirror reads with a ${READERS} connector`);
  const wiki = isWiki(reads.tracker);
  const source = await maybe<{ config: Record<string, unknown> }>(ctx.db, 'select config from sources where id = $1', [found.id]);
  const config = reads.settings.safeParse(source?.config);
  if (!config.success) throw badRequest(`${input.connector}'s settings do not read: ${config.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
  const at = config.data as { url: string; project?: string; space?: string };
  // A Confluence mapping is rules, each an import mapping of its own; a tracker's is one.
  const mappings: Mapping[] = wiki ? parseWikiMapping(input.mapping).items.map((r) => r.mapping) : [withStandardLabels(parseMapping(input.mapping), Object.keys(STANDARD_LABELS))];
  if (!wiki && !input.kind) throw badRequest(`a ${trackerName(reads.tracker)} mirror names the kind its tickets become`);
  if (wiki && mappings.length && !input.kind) throw badRequest('a mapping whose rules make template pages items names the kind they become');
  let kind: KindRow | undefined;
  if (input.kind) {
    kind = await kindNamed(ctx.db, p.orgId, input.kind, ws.slug);
    if (!kind || kind.workspace_id !== ws.id) throw badRequest(`${input.kind} is not a kind of ${ws.slug}; a mirror's items are a kind of its own space`);
  }
  const placed: Mapping[] = [];
  for (const m of mappings) placed.push((await inKindTerms(ctx.db, p.orgId, m, ws.slug)).mapping);
  const taken = await maybe<{ slug: string }>(ctx.db, 'select w.slug from workspace_mirrors m join workspaces w on w.id = m.workspace_id where m.source_id = $1 and m.workspace_id <> $2', [found.id, ws.id]);
  if (taken) throw badRequest(`${input.connector} already writes ${taken.slug}`);
  const site = at.url.replace(/\/$/, '');
  const project = (wiki ? at.space : at.project) ?? '';
  const declared: string[] = [];
  if (kind) for (const m of placed) declared.push(...(await declareMirrorLabels(ctx, p, ws.id, kind, m, { nests: !wiki })));
  await ctx.db.query(
    `insert into workspace_mirrors (workspace_id, org_id, source_id, tracker, site, project, kind_id, mapping, live, started_by, once, standard) values ($1, $2, $3, $11, $4, $5, $6, $7, true, $8, $9, $12)
     on conflict (workspace_id) do update set source_id = excluded.source_id, tracker = excluded.tracker, site = excluded.site, project = excluded.project, kind_id = excluded.kind_id, mapping = excluded.mapping, once = excluded.once, standard = excluded.standard, live = true, cut_by = null, cut_at = null,
       read_all = workspace_mirrors.read_all or $10::boolean or workspace_mirrors.mapping is distinct from excluded.mapping or workspace_mirrors.kind_id is distinct from excluded.kind_id,
       unmapped = case when workspace_mirrors.mapping is distinct from excluded.mapping or workspace_mirrors.kind_id is distinct from excluded.kind_id then '{}'::jsonb else workspace_mirrors.unmapped end`,
    [ws.id, p.orgId, found.id, site, project, kind?.id ?? null, input.mapping, p.userId.startsWith('connector:') ? null : p.userId, input.once ?? null, rearm, reads.tracker, wiki ? [] : Object.keys(STANDARD_LABELS)],
  );
  if (input.sister !== undefined) await setSister(ctx, p, ws.slug, input.sister);
  await say(ctx, p, rearm ? 'workspace.mirror.rearm' : 'workspace.mirror.start', ws, { connector: input.connector, ...(kind ? { kind: kind.address } : {}), project, site, ...(input.once ? { once: input.once } : {}), ...(declared.length ? { declared } : {}) });
  ctx.log.info(rearm ? 'workspace.mirror.rearm' : 'workspace.mirror.start', { workspaceId: ws.id, sourceId: found.id, project, declared: declared.length });
  return { mirror: (await mirrorOfWorkspace(ctx.db, ws.id))!, declared };
}

/**
 * The live mirror's own connector, when the caller may steer it behind the lock: the workspace's owner or a Platform
 * admin, acting at author, on the connector its live mirror reads with. Undefined otherwise, and the usual checks answer.
 */
export async function steeredMirrorConnector(ctx: AppContext, p: Principal, slug: string, connector: string): Promise<{ readonly ws: AccessibleWorkspace; readonly s: SourceRow } | undefined> {
  const ws = await requireWorkspace(ctx.db, p, slug, 'viewer');
  if (workspaceLock(ws) !== 'mirror' || ws.granted !== 'author' || !isWorkspaceOwner(p, ws)) return undefined;
  const s = await connectorIn(ctx.db, ws.id, connector);
  const m = s ? await mirrorOfWorkspace(ctx.db, ws.id) : undefined;
  return s && m?.live && m.source_id === s.id ? { ws, s } : undefined;
}

/** Refuses a change to a live mirror's connector past its switch and its schedule: its kind, client, settings, and name stay while it mirrors. */
export async function steerOnly(ctx: AppContext, ws: AccessibleWorkspace, s: SourceRow, input: ConnectorInput): Promise<void> {
  if (input.name === s.name && !connectorChanged(s, { connector: input.connector, client_id: input.clientId, config: input.config })) return;
  throw forbidden(`${await lockText(ctx.db, ws)}; its owner or a Platform admin may switch ${s.slug} on or off, set its schedule (every), and run it now, and nothing else of it changes while the mirror is live`);
}

/** A mirror after its cutover, and, when its work moves into its team's space, the plan of that move. */
export interface MirrorCut {
  readonly mirror: MirrorRow;
  readonly items: number;
  readonly folding?: FoldPlan;
}

/** What a cutover would do, with nothing written: the move into the space it sits under (VAN-3209), or none when it stays where it is. */
export async function cutoverPlan(ctx: AppContext, p: Principal, slug: string): Promise<{ readonly ws: AccessibleWorkspace; readonly mirror: MirrorRow; readonly plan?: FoldPlan }> {
  const ws = await owned(ctx, p, slug);
  const mirror = await mirrorOfWorkspace(ctx.db, ws.id);
  if (!mirror) throw badRequest(`${ws.slug} mirrors nothing`);
  const plan = await plannedFold(ctx, p, ws, mirror);
  return { ws, mirror, ...(plan ? { plan } : {}) };
}

/**
 * Cuts the mirror over: the connector stops and every item and its provenance stays. A mirror of tickets that sits under a
 * team's space moves whole into it (`sources/mirror-fold.ts`), also one that was cut over before; any other takes writes at once.
 */
export async function cutMirror(ctx: AppContext, p: Principal, slug: string): Promise<MirrorCut> {
  const { ws, mirror: m, plan } = await cutoverPlan(ctx, p, slug);
  if (plan) {
    await startFold(ctx, p, ws, m, plan);
    return { mirror: (await mirrorOfWorkspace(ctx.db, ws.id))!, items: await itemCount(ctx, ws.id), folding: plan };
  }
  if (!m.live) return { mirror: m, items: await itemCount(ctx, ws.id) };
  await ctx.db.transaction(async (tx) => {
    await tx.query('update workspace_mirrors set live = false, cut_by = $2, cut_at = now() where workspace_id = $1', [ws.id, p.userId.startsWith('connector:') ? null : p.userId]);
    // Its rules ran in the tracker until now: the hub's own count of them starts here.
    await tx.query('update kind_rules set made_at = now(), changed_at = now() where kind_id in (select id from item_kinds where workspace_id = $1)', [ws.id]);
    if (m.source_id) await tx.query('update sources set enabled = false, updated_at = now() where id = $1', [m.source_id]);
    await takeOverDesk(tx, m);
  });
  const items = await itemCount(ctx, ws.id);
  await say(ctx, p, 'workspace.mirror.cut', ws, { project: m.project, items });
  ctx.log.info('workspace.mirror.cut', { workspaceId: ws.id, sourceId: m.source_id, items });
  return { mirror: (await mirrorOfWorkspace(ctx.db, ws.id))!, items };
}

const itemCount = async (ctx: AppContext, workspaceId: string): Promise<number> => Number((await maybe<{ n: string }>(ctx.db, 'select count(*) as n from items where workspace_id = $1', [workspaceId]))?.n ?? 0);

/** The owner's read-only switch; it cannot be used while a live mirror locks the workspace. */
export async function setReadOnly(ctx: AppContext, p: Principal, slug: string, on: boolean): Promise<void> {
  const ws = await owned(ctx, p, slug);
  if (ws.mirror_live) throw new HttpError(409, `${ws.slug} is a live mirror, locked by its source; cut it over first, then its read-only switch works`);
  if (ws.read_only === on) return;
  await ctx.db.query('update workspaces set read_only = $2 where id = $1', [ws.id, on]);
  await say(ctx, p, 'workspace.read-only', ws, { on });
}

/** The native workspace a mirror sits under, or none. A sister is native: it mirrors nothing and has no sister itself. */
export async function setSister(ctx: AppContext, p: Principal, slug: string, sister: string | null): Promise<void> {
  const ws = await owned(ctx, p, slug);
  const m = await mirrorOfWorkspace(ctx.db, ws.id);
  if (m?.folding_at && (sister !== null || m.fold_moving)) throw new HttpError(409, m.fold_moving ? `the work of ${ws.slug} has begun to move, so it goes on: switch over again when it stopped` : `${ws.slug} is moving into its team's space; take that space away to call the move off, then name another`);
  let sisterId: string | null = null;
  if (sister !== null) {
    const s = await requireWorkspace(ctx.db, p, sister, 'viewer', { over: 'membership' });
    if (s.id === ws.id) throw badRequest('a space is not its own sister');
    if (s.sister_id || (await mirrorOfWorkspace(ctx.db, s.id))) throw badRequest(`${s.slug} is a mirror itself; a mirror sits under a native space`);
    if (await maybe(ctx.db, 'select 1 as x from workspaces where sister_id = $1', [ws.id])) throw badRequest(`${ws.slug} has mirrors of its own; it is a sister, not a mirror`);
    sisterId = s.id;
  }
  await ctx.db.transaction(async (tx) => {
    // A move that has not begun to move anything is called off: a live mirror copies again, and one cut over before takes writes again.
    if (m?.fold_error && !m.folding_at) await tx.query('update workspace_mirrors set fold_error = null where workspace_id = $1', [ws.id]);
    if (m?.folding_at) {
      const off = await tx.query('update workspace_mirrors set live = cut_at is null, folding_at = null, folding_by = null, fold_error = null where workspace_id = $1 and not fold_moving returning 1 as x', [ws.id]);
      if (!off.length) throw new HttpError(409, `the work of ${ws.slug} has begun to move, so it goes on`);
      if (m.source_id && !m.cut_at) await tx.query('update sources set enabled = true, updated_at = now() where id = $1', [m.source_id]);
    }
    await tx.query('update workspaces set sister_id = $2 where id = $1', [ws.id, sisterId]);
  });
  await say(ctx, p, 'workspace.sister', ws, { sister });
}

/** How much of what a team uses in its tracker comes across: things that do, of things in use (move-report.ts). */
export interface Carried {
  readonly across: number;
  readonly total: number;
}

const carriedOf = (m: { readonly uses_across: number | null; readonly uses_total: number | null } | undefined): { readonly carried?: Carried } => (m?.uses_total ? { carried: { across: m.uses_across ?? 0, total: m.uses_total } } : {});

/** A mirror that sits under a workspace. */
export interface MirrorUnder {
  readonly slug: string;
  readonly name: string;
  readonly tracker: string | null;
  readonly project: string | null;
  readonly live: boolean;
  readonly carried?: Carried;
}

/** The mirrors that sit under a workspace, for its page and outline. */
export async function mirrorsOf(ctx: AppContext, workspaceId: string): Promise<MirrorUnder[]> {
  const held = await heldSpacesOf(ctx.db, workspaceId);
  if (held) {
    const under = held.rows.filter((w) => w.sister_id === workspaceId && !w.disabled_at).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    return under.map((w) => {
      const m = held.mirrors.get(w.id);
      return { slug: w.slug, name: w.name, tracker: m?.tracker ?? null, project: m?.project ?? null, live: m?.live ?? false, ...carriedOf(m) };
    });
  }
  const rows = await ctx.db.query<Omit<MirrorUnder, 'carried'> & { uses_across: number | null; uses_total: number | null }>('select w.slug, w.name, m.tracker, m.project, coalesce(m.live, false) as live, m.uses_across, m.uses_total from workspaces w left join workspace_mirrors m on m.workspace_id = w.id where w.sister_id = $1 and w.disabled_at is null order by w.name', [workspaceId]);
  return rows.map(({ uses_across, uses_total, ...r }) => ({ ...r, ...carriedOf({ uses_across, uses_total }) }));
}

/** One act on a workspace's setup, as an agent asks for it through MCP, answered in a line or two. */
export async function workspaceAct(ctx: AppContext, p: Principal, slug: string, a: { readonly action: 'members' | 'owner' | 'leads' | 'starters' | 'mirror' | 'cutover' | 'sister' | 'readOnly' | 'archive'; readonly owner?: string | undefined; readonly leads?: readonly string[] | undefined; readonly starters?: readonly string[] | undefined; readonly remove?: boolean | undefined; readonly members?: readonly Member[] | undefined; readonly replace?: boolean | undefined; readonly connector?: string | undefined; readonly kind?: string | undefined; readonly mapping?: string | undefined; readonly sister?: string | null | undefined; readonly on?: boolean | undefined; readonly once?: 'cut' | 'archive' | undefined; readonly dryRun?: boolean | undefined }): Promise<string> {
  switch (a.action) {
    case 'members': {
      if (!a.members?.length) throw badRequest('members lists who, each { who: email, team:<slug>, or group:<name>, role: viewer|author }');
      const r = await setMembers(ctx, p, slug, a.members, a.replace ?? false);
      return `${slug}: granted ${r.granted}, invited ${r.invited} who have not signed in yet${a.replace ? `, removed ${r.removed}` : ''}${r.refused.length ? `\nrefused:\n${r.refused.join('\n')}` : ''}`;
    }
    case 'owner':
      if (!a.owner) throw badRequest('owner names the new owner by email');
      return ownerText(await transferOwner(ctx, p, whoOf(p), slug, a.owner));
    case 'leads':
      if (!a.leads?.length) throw badRequest('leads names the people, by email');
      return leadsText(await setLeads(ctx, p, whoOf(p), slug, a.remove ? { remove: a.leads } : { add: a.leads }));
    case 'starters':
      if (!a.starters?.length) throw badRequest('starters names the people by email, or team:<slug>');
      return startersText(await setStarters(ctx, p, whoOf(p), slug, a.remove ? { remove: a.starters } : { add: a.starters }));
    case 'mirror': {
      if (!a.connector || a.mapping === undefined) throw badRequest('mirror needs connector and mapping, and kind for a mirror of tickets or a Confluence mapping that makes items');
      const { mirror: m, declared } = await startMirror(ctx, p, slug, { connector: a.connector, kind: a.kind, mapping: a.mapping, ...(a.sister ? { sister: a.sister } : {}), ...(a.once ? { once: a.once } : {}) });
      const what = `${trackerName(m.tracker)} ${m.tracker === 'confluence' ? 'space' : 'project'} ${m.project} (${m.site})`;
      const each = m.tracker === 'confluence' ? 'page' : 'ticket';
      const line = m.once
        ? `${slug} copies ${what} once: when its connector has read every ${each} and sent every file the hub cuts it over${m.once === 'archive' ? ' and archives it' : ''}`
        : `${slug} is a live mirror of ${what}; only its connector writes it until you cut it over`;
      return `${line}${declared.length ? `\ndeclared labels: ${declared.join('; ')}` : ''}${m.read_all ? `\nits next run reads every ${each} again` : ''}`;
    }
    case 'cutover': {
      if (a.dryRun) {
        const { mirror: m, plan } = await cutoverPlan(ctx, p, slug);
        const now = await foldingOf(ctx, m);
        const how = now?.error ? `the move stopped: ${now.error}. Settle it, then cut over again and it goes on\n` : now ? `moving now, ${now.left} item${now.left === 1 ? '' : 's'} to go; what is left:\n` : '';
        if (plan) return `${how}${foldText(plan)}`;
        return m.live ? `cutting ${slug} over stops its connector; its items stay in it, and it takes writes. Name the team's space as its sister first, and its work moves there` : `${slug} is cut over already, and sits under no space its work could move into`;
      }
      const { mirror, items, folding } = await cutMirror(ctx, p, slug);
      if (folding) return `${foldText(folding, true)}\n${slug} stays locked until the move ends. cutover with dryRun says how far it is`;
      if (mirror.tracker === 'confluence') return `${slug} is cut over from Confluence space ${mirror.project}: its connector stopped, its pages and ${items} items stay, and it takes writes now. Make the Confluence space read-only in Confluence, so nobody keeps writing there`;
      return `${slug} is cut over from ${trackerName(mirror.tracker)} project ${mirror.project}: its connector stopped, its ${items} items keep their ${trackerName(mirror.tracker)} keys, and it takes writes now`;
    }
    case 'sister':
      if (a.sister === undefined) throw badRequest('sister names the native space, or null for none');
      await setSister(ctx, p, slug, a.sister);
      return a.sister ? `${slug} sits under ${a.sister}` : `${slug} sits under no space`;
    case 'readOnly':
      if (a.on === undefined) throw badRequest('on is true or false');
      await setReadOnly(ctx, p, slug, a.on);
      return `${slug} is ${a.on ? 'read-only' : 'open to writes'}`;
    case 'archive':
      await archiveWorkspace(ctx, p, whoOf(p), slug);
      return `${slug} is archived: kept whole and read-only, and nobody sees it anywhere until a Platform admin restores it from the admin console`;
  }
}

/** A move into the team's space under way: when it began, the items still to go, and what stopped it, for its owner to settle. */
export interface Folding {
  /** When it was asked for; none for a one-time copy that is whole and could not start its move. */
  readonly since?: Date;
  readonly left: number;
  readonly error?: string;
}

/** The move of a mirror's work under way, or none. */
export async function foldingOf(ctx: AppContext, m: MirrorRow): Promise<Folding | undefined> {
  return m.folding_at || m.fold_error ? { ...(m.folding_at ? { since: m.folding_at } : {}), left: await itemCount(ctx, m.workspace_id), ...(m.fold_error ? { error: m.fold_error } : {}) } : undefined;
}

/** What a workspace's pages show of its source, its sister, and the mirrors under it. */
export interface MirrorView {
  readonly mirror?: { readonly tracker: string; readonly site: string; readonly project: string; readonly live: boolean; readonly cutAt?: Date; readonly unmapped: Readonly<Record<string, Readonly<Record<string, number>>>>; readonly notCarried: readonly string[]; readonly carried?: Carried; readonly folding?: Folding };
  readonly sister?: { readonly slug: string; readonly name: string };
  readonly mirrors: readonly MirrorUnder[];
}

/** What a workspace mirrors and what mirrors it, asked once a request. */
export function mirrorView(ctx: AppContext, ws: Pick<AccessibleWorkspace, 'id' | 'sister_id'>): Promise<MirrorView> {
  return once(`mirror-view\n${ws.id}\n${ws.sister_id ?? ''}`, ['workspaces', 'workspace_mirrors', 'workspace_mirror_pages'], () => readMirrorView(ctx, ws));
}

async function readMirrorView(ctx: AppContext, ws: Pick<AccessibleWorkspace, 'id' | 'sister_id'>): Promise<MirrorView> {
  const held = await heldSpacesOf(ctx.db, ws.id);
  // Only a space that mirrors a tracker, or did, reads its mirror's whole row.
  const m = !held || held.mirrors.has(ws.id) ? await mirrorOfWorkspace(ctx.db, ws.id) : undefined;
  const sisterRow = ws.sister_id ? (held?.byId.get(ws.sister_id) ?? (await workspaceById(ctx.db, ws.sister_id))) : undefined;
  const sister = sisterRow ? { slug: sisterRow.slug, name: sisterRow.name } : undefined;
  const folding = m ? await foldingOf(ctx, m) : undefined;
  return { ...(m ? { mirror: { tracker: m.tracker, site: m.site, project: m.project, live: m.live, ...(m.cut_at ? { cutAt: m.cut_at } : {}), unmapped: m.unmapped, notCarried: [...(m.setup?.lines ?? []), ...(m.tracker === 'confluence' ? wikiLines(await wikiFacts(ctx.db, ws.id)) : [])], ...carriedOf(m), ...(folding ? { folding } : {}) } } : {}), ...(sister ? { sister } : {}), mirrors: await mirrorsOf(ctx, ws.id) };
}
