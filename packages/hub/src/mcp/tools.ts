/**
 * The document tools that are not text: delete, move, history, diff, a
 * workspace's icons, and the workspaces themselves. Reading and writing
 * are the five verbs in text-tools.ts; review tools (comments, people,
 * mentions, reactions, recordings) are in review-tools.ts. Each call runs as the bearer's principal.
 */
import { spaceTagsAct } from '../space-tags.ts';
import { SpaceTagsSchema, type SpaceTag } from '../tracking/tags.ts';
import { shownDocument } from '../access/narrowing.ts';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { memberWorkspaces, requireDelete, requireWorkspace, workspaceBySlug, workspaceLock, type RoleCheck } from '../authz.ts';
import { unmark } from '../areas/mark.ts';
import { areaAct, areaNames, areasSeen, setAreaNames } from '../areas/space-area.ts';
import { AreaDefinitionSchema, definitionText, type AreaDefinition } from '../areas/definitions.ts';
import { ClearsSchema, type Clears } from '../areas/clearance.ts';
import { foldTwin } from '../areas/fold.ts';
import { movedAct, passageAct } from '../desk/acts.ts';
import { movePassage } from '../journal/passage.ts';
import { EVERYONE } from '../areas/words.ts';
import { inSession } from '../areas/area.ts';
import { workspaceAct } from '../workspace-mirror.ts';
import { LEADS_MAX } from '../leads.ts';
import { STARTERS_MAX } from '../starters-give.ts';
import { MEMBERS_MAX, MemberSchema, type Member } from '../workspace-members.ts';
import { moveDocument } from '../documents/move.ts';
import { reorganize, reorganizeText, undoReorganization } from '../identity/reorganize.ts';
import { intoDocument, splitViews } from '../documents/split.ts';
import { moveRegistry } from '../decisions/registry-move.ts';
import { kindOfDocument } from '../tracking/kinds.ts';
import { spaceCode } from '../tracking/codes.ts';
import { createTeamWorkspace } from '../workspace-create.ts';
import { deleteDocument } from '../documents/delete.ts';
import { headVersion, listVersions, versionById, type DocumentRow } from '../documents/repo.ts';
import { deleteWorkspaceIcon, iconType, listWorkspaceIcons, putWorkspaceIcon, ICON_TYPES } from '../workspace-icons.ts';
import { unifiedDiff } from '../documents/merge.ts';
import { HttpError } from '../http.ts';
import { decisionHistory } from '../decisions/read.ts';
import { parseAddress } from '../text/address.ts';
import { guardFor, text } from './run.ts';
import { WORKSPACE_ICONS, type IconFormat } from '@vantage/mcp';
import { clockOf } from '../day.ts';
import { publishedStyles, publishStyle, styleImpact } from '../documents/styles.ts';
import { editionAddress, editionsOf, publishedAs, publishEdition } from '../documents/editions.ts';
import { boardToDiagram, notesToItems } from '../documents/board-acts.ts';
import { writeDeckFrom } from '../documents/deck-from.ts';
import { documentLink } from '../text/links.ts';
import { journalWorkspace, versionLine } from '../journal/text.ts';
import { dayVersions } from '../journal/store.ts';
import { dayStrikeText, strikeDay } from '../journal/strike.ts';
import { strikeFromHistory, strikeText } from '../decisions/strike.ts';
import { DATED, inWindow, nextPage, windowOf, type Dated } from './dated.ts';


interface Ref {
  readonly workspace: string;
  readonly document: string;
}

type MoveArgs = {
  address?: string | undefined;
  to?: string | undefined;
  slug?: string | undefined;
  views?: string[] | undefined;
  into?: string | undefined;
  passage?: string | undefined;
  plan?: { thing: string; to?: string | undefined; slug?: string | undefined; registry?: string | undefined; number?: number | undefined; category?: number | undefined; folder?: string | undefined; from?: string | undefined; drop?: boolean | undefined; template?: string | undefined; as?: string | undefined }[] | undefined;
  undo?: string | undefined;
  dryRun?: boolean | undefined;
  message?: string | undefined;
  as?: string | undefined;
};

export function registerHubTools(server: McpServer, ctx: AppContext, p: Principal): void {
  const log = ctx.log.child({ surface: 'mcp', userId: p.userId });
  const who = p.token ? `${p.userId} via token ${p.token.id}` : p.userId;
  const guarded = guardFor(log);
  const doc = async (workspace: string, document: string, role: 'viewer' | 'author', o: RoleCheck = {}): Promise<{ ws: Awaited<ReturnType<typeof requireWorkspace>>; d: DocumentRow }> => {
    const ws = await requireWorkspace(ctx.db, p, workspace, role, o);
    const d = await shownDocument(ctx.db, p, ws.id, document);
    if (!d) throw new HttpError(404, `document ${workspace}/${document} not found`);
    return { ws, d };
  };
  const ref = { workspace: z.string().describe('Space slug'), document: z.string().describe('Document slug') };
  server.registerTool(
    'vantage_delete',
    {
      description:
        "Delete a document for good: its versions, comments, guest links, and publications go with it, and nothing brings it back. Only when the person asks to delete that diagram by name; never to clean up or to start over. The space's rule decides who may: by default the person who made it, the space owner, and Platform admins.",
      inputSchema: ref,
    },
    guarded<Ref>('vantage_delete', async ({ workspace, document }) => {
      const { ws, d } = await doc(workspace, document, 'author');
      requireDelete(p, ws, d.created_by);
      await deleteDocument(ctx, { orgId: p.orgId, userId: p.userId, who, surface: 'mcp' }, d);
      return text(`deleted ${ws.slug}/${d.slug} (${d.name})`);
    }),
  );

  server.registerTool(
    'vantage_move',
    {
      description:
        "Move a document to another space, give it a new slug, or both; split some of its views into another document; or move a whole decision registry to another space. A program keeps its diagrams, decisions, roadmap, and work in a space of its own; this is how they get there. A document keeps its id, versions, comments, guest links, and every link to its boxes; when it defines a kind of item, the kind and its items go with it; its old address stays an alias that sends people and tools to the new one. A new slug follows the rule a new document's does, and is refused when the space already has a document there. A split (views and into) is how views leave a document: write each view into the other document first, with what it draws, then split; the views are taken out of this one in one version, and an old link that names one by ?view= opens the other document. A split already done by hand is recorded the same way. A registry keeps its prefix, so every citation still resolves. The caller must be able to delete the document where it is (the space's delete rule) and author where it goes. With passage, a passage of a journal day moves into the same day of the space to names. A reorganization (plan, in place of address) moves many records and documents in one act: each step names a thing by any address it had and where it goes (a record: registry, number, category; a document: to, slug, folder); every link the hub knows is rewritten once per source, old addresses stay aliases, and the answer names the act's id. A plan also files documents into folders and makes, moves, renames, and drops folders: a document's folder is its path from the top split by / (Plans / 2027), made when missing, empty for the top; a folder step names the space as thing, the folder as from (its path, or x/<id>), and its new path as folder, its page template as template (guide#page-fields), or drop: true for an empty one; thing and folder alone make one. Folders move first, then documents, then drops. Draft it with dryRun: true. A plan that changes an address waits for a person to apply it; one that only files documents and moves folders changes no address, and you apply it. Undo with the act's id applies its inverse.",
      inputSchema: {
        address: z.string().min(1).optional().describe('workspace/document, or a registry prefix (KD); absent with plan or undo'),
        to: z.string().min(1).optional().describe('Slug of the space it goes to; default the one it is in. Required for a registry'),
        slug: z.string().min(1).optional().describe('For a document: the slug it takes; default the one it has'),
        views: z.array(z.string().min(1)).min(1).max(200).optional().describe('A split, with into and in place of to and slug: the view ids that now live in into'),
        into: z.string().min(3).optional().describe('With views: workspace/document that already holds each view'),
        passage: z.string().min(1).max(100_000).optional().describe('With a journal day as address and to: the passage that moves, exactly as it reads on the day and found once'),
        plan: z
          .array(
            z
              .object({
                thing: z.string().min(1).describe('SHOP-2001, workspace/document, or x/<id>; a space for a folder step'),
                to: z.string().min(1).optional().describe('A document: the space it goes to'),
                slug: z.string().min(1).optional().describe('A document: the slug it takes'),
                folder: z.string().optional().describe('A document: the folder it goes in, Plans / 2027, made when missing; empty for the top. A folder step: where the folder goes, its own name last'),
                from: z.string().min(1).optional().describe('A folder step: the folder that moves or drops, by its path or x/<id>'),
                template: z.string().optional().describe('A folder step: the page template that gives its pages their fields and a new page its start (meeting-notes, shop/release-note); empty for none'),
                drop: z.boolean().optional().describe('With from: remove the folder, empty as the plan leaves it'),
                before: z.string().optional().describe('What it goes just before, of the documents (slug) and folders (name) beside it; empty for last'),
                registry: z.string().min(1).optional().describe('A record: the registry it goes to'),
                number: z.number().int().optional().describe('A record: its exact new number'),
                category: z.number().int().optional().describe('A record: its new category'),
                as: z.string().min(1).max(30).optional().describe("Into an area of a space: what it is, one of the kinds the area holds"),
              })
              .strict(),
          )
          .min(1)
          .max(500)
          .optional()
          .describe('A reorganization: many things, each to a new place, in one act'),
        undo: z.string().min(1).optional().describe('The id of a reorganization to undo by its inverse'),
        dryRun: z.boolean().optional().describe('With plan or undo: report every move and rewrite, and change nothing'),
        message: z.string().max(500).optional().describe('With plan: for the history. A move out of an area of a space, or into its Everyone area: why, kept with who moved it (VAN-2033)'),
        as: z.string().min(1).max(30).optional().describe("A move into an area of a space: what it is, one of the kinds the area's definition holds (VAN-2040). A thing stays in its space unless it surely must be hidden: read the definition first (vantage_workspaces action area)"),
      },
    },
    guarded<MoveArgs>('vantage_move', async ({ address, to, slug, views, into, passage, plan, undo, dryRun, message, as }) => {
      if (plan || undo) {
        if (address || views || into || passage !== undefined) return text('a reorganization takes plan (or undo) alone; name each thing in its steps', true);
        const r = undo ? await undoReorganization(ctx, p, undo, dryRun === true) : await reorganize(ctx, p, { steps: plan!.map(({ to: ws, ...s }) => ({ ...s, ...(ws !== undefined ? { workspace: ws } : {}) })), dryRun: dryRun === true, ...(message !== undefined ? { message } : {}) });
        return text(reorganizeText(r));
      }
      if (passage !== undefined) {
        const a = parseAddress(address ?? '');
        if (a.kind !== 'journal-day' || !to || slug || views || into) return text('a passage moves from a journal day (address: <space>/journal/YYYY-MM-DD) to a space (to), and takes nothing else', true);
        const r = await movePassage(ctx, p, a.workspace, a.day, passage, to);
        await passageAct(ctx, p, r.area, r.back);
        return text(`moved the passage (${passage.length} characters) from ${address} into ${r.area.slug}'s day ${a.day}`);
      }
      if (!address) return text('name the thing to move (address), or a reorganization (plan)', true);
      const slash = address.indexOf('/');
      if (views || into) {
        if (!views || !into) return text('a split names both the views that move (views) and the document they go to (into)', true);
        if (to || slug || slash < 0) return text('a split takes a document address with views and into alone; move or rename it in its own call', true);
        const { ws, d } = await doc(address.slice(0, slash), address.slice(slash + 1), 'author');
        const target = await intoDocument(ctx, p, into);
        const r = await splitViews(ctx, { orgId: p.orgId, userId: p.userId, who, surface: 'mcp', inSession: inSession(p), why: message, as, principal: p }, { document: d, workspace: ws }, views, target);
        const left = r.views.filter((v) => !r.taken.includes(v));
        return text([
          `split ${r.views.join(', ')} from ${ws.slug}/${d.slug} into ${target.workspace.slug}/${target.document.slug}; an old link to each view opens it there. ${documentLink(ctx, target.workspace.slug, target.document.slug)}`,
          ...(r.taken.length ? [`took ${r.taken.join(', ')} out of ${ws.slug}/${d.slug} in one version`] : []),
          ...(left.length ? [`${left.join(', ')} had already left ${ws.slug}/${d.slug}; only the link was recorded`] : []),
        ].join('\n'));
      }
      if (slash < 0) {
        if (!to) return text('to is required to move a registry', true);
        if (slug) return text('a registry has no slug; it keeps its prefix', true);
        const r = await moveRegistry(ctx, p, who, address.trim().toUpperCase(), to, message, as);
        return text(r.from === r.to ? `registry ${r.prefix} is already in ${r.to}` : `moved registry ${r.prefix} (${r.records} records) from ${r.from} to ${r.to}; its citations are unchanged`);
      }
      if (!to && !slug) return text('name the space it goes to (to), a new slug (slug), or both', true);
      // A move to another workspace is a write there, checked below; only a rename writes here.
      const { ws, d } = await doc(address.slice(0, slash), address.slice(slash + 1), 'author', { leaving: Boolean(to) });
      requireDelete(p, ws, d.created_by);
      const target = to ? await requireWorkspace(ctx.db, p, to, 'author') : ws;
      const kind = await kindOfDocument(ctx.db, d.id);
      const moved = await moveDocument(ctx, { orgId: p.orgId, userId: p.userId, who, surface: 'mcp', inSession: inSession(p), why: message, as }, d, { workspace: target, slug });
      const from = `${ws.slug}/${d.slug}`;
      if (moved.workspace_id === d.workspace_id && moved.slug === d.slug) return text(`${from} is already there`);
      await movedAct(ctx, p, d, target);
      const across = target.id !== d.workspace_id;
      const items = kind && across ? Number((await ctx.db.query<{ n: number }>('select count(*)::int as n from items where kind_id = $1', [kind.id]))[0]!.n) : 0;
      // Its items take the keys of the space it went to, unless the kind keeps numbers of its own (VAN-3144).
      const code = kind && across && items && !kind.series_id ? await spaceCode(ctx.db, target.id) : undefined;
      const went = kind && across ? [`kind ${(await kindOfDocument(ctx.db, d.id))?.address ?? kind.address} and its ${items} items went with it${code ? `, under ${code} keys now; each old key still finds its item` : ''}`] : [];
      const relinked = moved.relinked ? [...(moved.relinked.rewritten.length ? [`links rewritten to follow it in: ${moved.relinked.rewritten.join(', ')}`] : []), ...(moved.relinked.left.length ? [`links that could not follow it; fix each by hand:\n${moved.relinked.left.map((l) => `- ${l}`).join('\n')}`] : [])] : [];
      return text([`${across ? 'moved' : 'renamed'} ${from} to ${target.slug}/${moved.slug}; ${from} now sends people and tools there. ${documentLink(ctx, target.slug, moved.slug)}`, ...went, ...relinked].join('\n'));
    }),
  );

  server.registerTool(
    'vantage_workspaces',
    {
      description:
        "The spaces you may open, or make a team space you author. A program gets a space of its own for its diagrams, decisions, roadmap, and work; a platform gets one for what its programs share. Make one before writing a program's first document when none names it. members sets a space's members in bulk (each person by email, team:<slug>, or a sign-in group as group:<name>, given exactly that role, up or down; a Platform admin grants a group before anyone in it signs in; replace sets the whole roster). A mirror (VAN-3076) is a space a jira-mirror or youtrack-mirror connector (a project) or a confluence-mirror connector (a Confluence space, VAN-3202) writes, locked while it is live: mirror makes one live, cutover turns it off: a project's mirror under a native space moves whole into it and is archived (VAN-3209; dryRun says each new key and what stands in the way first), any other takes writes, sister names the native space it sits under, readOnly locks any space that is not a live mirror. archive takes a team space out of service (VAN-3077): kept whole and read-only, in no list, search, or answer for anyone until a Platform admin restores it; a live mirror is cut over first. owner hands a team space to another person by email (owner): they must have signed in here, and the old owner keeps it as an author. leads names a space's leads by email (leads; remove true takes them off): only leads change its kinds and their rules and its boards' shared views, and another author's change is kept as a proposal to them (VAN-3179); its owner always leads. starters gives people or teams the right to start builders in a space (starters; remove true takes it back): only an author by name holds it, its owner always has it, and an author without it asks for each start. Only the space's owner or a Platform admin sets owner, leads, starters, mirror, cutover, sister, readOnly, and archive. area adds an area to a space or changes one (VAN-2033): area names it for what it protects, from the estate's list (Legal and Security to start); members clears people and groups for it as viewer or author (replace sets the whole list), steward names the cleared person who alone moves things out, remove takes an empty area away; with no area it lists the space's areas. area Everyone opens the one area the whole organization reads and the space's authors write (VAN-2033 point 11): it takes no members and no steward, a move into it says why, and nothing marked sensitive or restricted goes in. Only the space's owner or a Platform admin sets areas, and being a member of the space clears nobody. areaNames sets the estate's area definitions (definitions, or bare names), a Platform admin only: each says what its areas hold, and a move into an area names one of its kinds (as). With no area, area lists the space's areas with what each holds; read it before you move a thing in, and keep a thing in its space unless it surely must be hidden (VAN-2040). fold makes a twin restricted space (slug) an area of another space (into), named area, keeping its address and keys; split sends documents (by slug) and registries (by prefix) into another area of that space; each area clears the people the twin cleared by hand, never a grant from the scope tree, or the ones clears names for it; a Platform admin applies it, and dryRun says what it would do and lists who each area would clear. unmark clears the mark a refusal names, in your own session, with why. tags lists the space's tags (VAN-3219), the plain words its items may carry, each with a hint for when it applies; with tags, its leads set the whole list ([] clears it). An item takes only a tag its space lists; an area keeps its space's (guide#tags).",
      inputSchema: {
        action: z.enum(['list', 'create', 'members', 'owner', 'leads', 'starters', 'mirror', 'cutover', 'sister', 'readOnly', 'archive', 'area', 'areaNames', 'fold', 'unmark', 'tags']).default('list'),
        name: z.string().min(1).max(120).optional().describe('For create: the display name'),
        slug: z.string().min(1).max(64).optional().describe('For create: the url slug; default the slug of the name. For every other action but list: the space'),
        members: z.array(MemberSchema).max(MEMBERS_MAX).optional().describe('For members: who and their role'),
        replace: z.boolean().optional().describe('For members and area: true removes every other person and team grant and waiting invite'),
        area: z.string().min(1).max(40).optional().describe("For area: the area's name, such as Legal or Security, or Everyone: the whole organization reads it, and the space's authors write it"),
        steward: z.string().min(1).max(254).optional().describe('For area: the person who moves things out of it, by email'),
        names: z.array(z.string().min(1).max(40)).max(20).optional().describe("For areaNames: names kept bare: Legal and Security keep their starting definitions, another holds nothing until defined"),
        definitions: z.array(AreaDefinitionSchema).max(20).optional().describe("For areaNames, with names the estate's whole list (VAN-2040): each area name with a line on what it is for, the kinds it holds (kind, means), and what it does not hold (not)"),
        into: z.string().min(1).max(64).optional().describe('For fold: the space the twin becomes an area of'),
        split: z.array(z.object({ thing: z.string().min(1).max(120).describe('A document of the twin by its slug, or a registry by its prefix'), area: z.string().min(1).max(40).describe('The area of into it goes to') }).strict()).max(500).optional().describe('For fold: what goes into another area than the one the twin becomes'),
        clears: ClearsSchema.optional().describe('For fold: who an area it fills clears, in place of the people the twin cleared by hand; its steward is always cleared, and an area that is there already keeps its own'),
        dryRun: z.boolean().optional().describe('For fold and cutover: say what it would do, and change nothing'),
        tags: SpaceTagsSchema.optional().describe('For tags: the whole list, each a name (one lower-case word, or words joined by dashes) and a hint that says when an item carries it'),
        owner: z.string().min(1).max(254).optional().describe('For owner: the new owner, by email'),
        leads: z.array(z.string().min(1).max(254)).max(LEADS_MAX).optional().describe('For leads: the people, by email'),
        starters: z.array(z.string().min(1).max(254)).max(STARTERS_MAX).optional().describe('For starters: the people by email, or team:<slug>'),
        remove: z.boolean().optional().describe('For leads and starters: true takes the people named off. For area: true removes the area, once it is empty'),
        connector: z.string().min(1).optional().describe('For mirror: the slug of a jira-mirror, youtrack-mirror, or confluence-mirror connector in the space'),
        kind: z.string().min(1).optional().describe("For mirror: the prefix of the space's kind its tickets, or its Confluence template pages, become; a Confluence mapping with no rules needs none"),
        mapping: z.string().min(1).max(200_000).optional().describe("For mirror: the import's mapping file, as YAML (vantage_work_import writes a starter); for Confluence, items: rules that make template pages items (guide#mirroring-a-confluence-space-into-a-space), or items: [] for pages only"),
        sister: z.string().min(1).optional().describe('For mirror and sister: the native space it sits under; none for no sister'),
        on: z.boolean().optional().describe('For readOnly: true locks it, false opens it'),
        why: z.string().min(1).max(500).optional().describe('For unmark: why; kept in the audit log'),
        once: z.enum(['cut', 'archive']).optional().describe('For mirror: copy the project once (VAN-3078); once every ticket is pushed and written and no file is owed, the hub cuts it over, and with archive archives it. A push that failed for good makes the next run read every ticket again. An archived Jira project is read issue by issue by key'),
      },
    },
    guarded<{ action?: 'list' | 'create' | 'members' | 'owner' | 'leads' | 'starters' | 'mirror' | 'cutover' | 'sister' | 'readOnly' | 'archive' | 'area' | 'areaNames' | 'fold' | 'unmark' | 'tags' | undefined; tags?: SpaceTag[] | undefined; why?: string | undefined; area?: string | undefined; into?: string | undefined; split?: { thing: string; area: string }[] | undefined; clears?: Clears | undefined; dryRun?: boolean | undefined; steward?: string | undefined; names?: string[] | undefined; definitions?: AreaDefinition[] | undefined; name?: string | undefined; slug?: string | undefined; members?: Member[] | undefined; replace?: boolean | undefined; owner?: string | undefined; leads?: string[] | undefined; starters?: string[] | undefined; remove?: boolean | undefined; connector?: string | undefined; kind?: string | undefined; mapping?: string | undefined; sister?: string | undefined; on?: boolean | undefined; once?: 'cut' | 'archive' | undefined }>('vantage_workspaces', async (args) => {
      if (args.action === 'create') {
        if (!args.name) return text('name is required to make a space', true);
        const made = await createTeamWorkspace(ctx, p, who, { name: args.name, slug: args.slug });
        return text(`made space ${made.slug} (${made.name}); you are its author`);
      }
      if (args.action === 'areaNames') return text(await setAreaNames(ctx, p, [...(args.names ?? []), ...(args.definitions ?? [])]));
      if (args.action === 'tags') return args.slug ? text(await spaceTagsAct(ctx, p, who, args.slug, args.tags)) : text('slug names the space whose tags you read or set', true);
      if (args.action === 'area') {
        if (!args.slug) return text('slug names the space whose areas you set', true);
        if (!args.area) {
          const { space, areas } = await areasSeen(ctx, p, args.slug);
          return text(areas.length ? [...areas.map((a) => a.everyone ? `${a.slug}  ${a.name}  (the whole organization reads it, the authors of ${space.slug} write it)\n  A move in says why (message, or why on an item); never a thing marked sensitive or from a restricted place` : `${a.slug}  ${a.name}  (${a.cleared} cleared, stewarded by ${a.steward ?? 'nobody'})\n  ${a.definition ? definitionText(a.definition) : `${a.name} has no definition, so it takes nothing in`}`), `A thing stays in ${space.slug} unless it surely must be hidden (VAN-2040); a move into an area that protects names its kind as as.`].join('\n') : `${space.slug} has no areas; the names to pick from: ${(await areaNames(ctx.db, p.orgId)).join(', ')}, or ${EVERYONE}, which the whole organization reads`);
        }
        return text(await areaAct(ctx, p, args.slug, { name: args.area, members: args.members, replace: args.replace, steward: args.steward, remove: args.remove }));
      }
      if (args.action === 'fold') {
        if (!args.slug || !args.into || !args.area) return text('fold names the twin (slug), the space it goes into (into), and the area it becomes (area)', true);
        return text(await foldTwin(ctx, p, { twin: args.slug, into: args.into, name: args.area, split: args.split, clears: args.clears, dryRun: args.dryRun === true }));
      }
      if (args.action === 'unmark') {
        if (!args.slug) return text('slug names your restricted area', true);
        const area = await workspaceBySlug(ctx.db, p.orgId, args.slug);
        if (!area) return text(`no space ${args.slug}`, true);
        return text(await unmark(ctx.db, ctx.log, p, area, args.why));
      }
      if (args.action && args.action !== 'list') {
        if (!args.slug) return text(`slug names the space to ${args.action}`, true);
        return text(await workspaceAct(ctx, p, args.slug, { ...args, action: args.action, ...(args.sister !== undefined ? { sister: args.sister === 'none' ? null : args.sister } : {}) }));
      }
      const rows = await memberWorkspaces(ctx.db, p);
      const slugOf = new Map(rows.map((w) => [w.id, w.slug]));
      return text(rows.map((w) => `${w.slug}  ${w.name}  (${w.kind}, ${w.role}${workspaceLock(w) ? `, ${workspaceLock(w) === 'mirror' ? 'live mirror' : 'read-only'}` : ''}${w.sister_id ? `, under ${slugOf.get(w.sister_id) ?? 'a space you cannot open'}` : ''})`).join('\n') || 'no spaces');
    }),
  );

  server.registerTool(
    WORKSPACE_ICONS.name,
    { description: WORKSPACE_ICONS.description, inputSchema: WORKSPACE_ICONS.shape },
    guarded<{ workspace: string; action: 'list' | 'put' | 'delete'; id?: string | undefined; data?: string | undefined; format?: IconFormat | undefined }>(WORKSPACE_ICONS.name, async (args) => {
      const ws = await requireWorkspace(ctx.db, p, args.workspace, args.action === 'list' ? 'viewer' : 'author');
      const actor = { orgId: p.orgId, who, surface: 'mcp' as const };
      if (args.action === 'list') {
        const rows = await listWorkspaceIcons(ctx.db, ws.id);
        return text(rows.length ? rows.map((r) => `${r.id} (${r.content_type}, ${r.size} bytes)`).join('\n') : 'the space has no icons of its own');
      }
      if (!args.id) return text('id is required', true);
      if (args.action === 'delete') {
        await deleteWorkspaceIcon(ctx, actor, ws.id, args.id);
        return text(`deleted ${args.id}; documents in ${ws.slug} re-render`);
      }
      if (!args.data) return text('data is required for put', true);
      const type = iconType(undefined, `icon.${args.format ?? 'svg'}`);
      if (!type) return text(`format must be one of ${ICON_TYPES.join(', ')}`, true);
      const row = await putWorkspaceIcon(ctx, actor, ws.id, args.id, new Uint8Array(Buffer.from(args.data, 'base64')), type);
      return text(`stored ${row.id} (${row.content_type}, ${row.size} bytes); documents in ${ws.slug} re-render`);
    }),
  );

  server.registerTool(
    'vantage_history',
    {
      description: 'The versions of a document or a journal day, or the revisions of a decision record, newest first: when, who, and why. from and to keep the days between; a long history answers a page and names the call for the next.',
      inputSchema: { address: z.string().describe('workspace/document, a journal day such as ~/journal/2026-12-01, or a record such as SHOP-2001'), limit: z.number().int().min(1).max(200).optional(), ...DATED },
    },
    guarded<{ address: string; limit?: number | undefined } & Dated>('vantage_history', async (args) => {
      const a = parseAddress(args.address);
      const w = windowOf(args);
      const limit = args.limit ?? 20;
      const skip = args.skip ?? 0;
      const page = <T>(rows: readonly T[], line: (r: T) => string, none: string) => {
        const shown = rows.slice(0, limit);
        const more = rows.length > limit ? [nextPage('vantage_history', { address: args.address, ...(args.limit ? { limit } : {}) }, args, shown.length)] : [];
        return text([...shown.map(line), ...more].join('\n') || none);
      };
      if (a.kind === 'record') {
        const revs = (await decisionHistory(ctx, p, a.ref)).filter((r) => inWindow(w, new Date(r.createdAt))).slice(skip, skip + limit + 1);
        return page(revs, (r) => `${clockOf(r.createdAt)}  ${r.author ?? '-'} (${r.surface})  ${r.message}`, 'no history');
      }
      if (a.kind === 'journal-day') {
        const ws = await journalWorkspace(ctx, p, a.workspace, 'viewer');
        const versions = (await dayVersions(ctx, ws.id, a.day, 1000)).filter((v) => inWindow(w, v.createdAt)).slice(skip, skip + limit + 1);
        return page(versions, versionLine, 'no versions');
      }
      if (a.kind !== 'document') return text('history is kept for a document (workspace/document), a journal day (~/journal/2026-12-01), and a record (SHOP-2001)', true);
      const { d } = await doc(a.workspace, a.document, 'viewer');
      const versions = await listVersions(ctx.db, d.id, limit + 1, w, skip);
      return page(versions, (v) => `${v.id}  ${clockOf(v.created_at)}  ${v.surface}  ${v.credit_user_id ?? '-'}${v.credit_user_id !== v.author_user_id ? ' (housekeeping)' : ''}  ${v.message || '(no message)'}${v.parent_id ? '' : '  [root]'}`, 'no versions');
    }),
  );

  server.registerTool(
    'vantage_strike',
    {
      description:
        "Strike words from the history of a decision record or a journal day that should never have been written there: a person's own circumstances, a secret, a name. First take them off what it reads now (vantage_patch), then strike each passage, copied exactly as an old revision or version reads. Every earlier revision or version reads [struck] in its place, and a record's audit entries too. On a record, those who rule it strike any passage, and anyone else only words found nowhere but in revisions they wrote; on a journal day, its authors. The audit log keeps that you struck, never the words.",
      inputSchema: {
        address: z.string().describe('A record such as SHOP-2001, or a journal day such as ~/journal/2026-12-01'),
        text: z.array(z.string()).min(1).max(20).describe('Each passage to strike, exactly as the history holds it'),
      },
    },
    guarded<{ address: string; text: string[] }>('vantage_strike', async ({ address, text: passages }) => {
      const a = parseAddress(address);
      if (a.kind === 'record') return text(strikeText(await strikeFromHistory(ctx, p, a.ref, { text: passages })));
      if (a.kind === 'journal-day') return text(dayStrikeText(await strikeDay(ctx, p, a.workspace, a.day, passages)));
      return text('a strike names a record (SHOP-2001) or a journal day (~/journal/2026-12-01)', true);
    }),
  );

  server.registerTool(
    'vantage_styles',
    {
      description: 'The styles decks are drawn in (guide#styles): with no address, every published style you can name in a deck; with one, its editions, or publish its head as the next edition. A space\'s page template is published the same way (guide#page-templates). Only its stewards, the authors of its space, publish; a style\'s answer lists the decks that follow it and the slides that no longer fit.',
      inputSchema: { address: z.string().optional().describe('The style or page template document, workspace/document; leave out to list the published styles'), publish: z.string().optional().describe('Publish the head as the next edition, with this note') },
    },
    guarded<{ address?: string | undefined; publish?: string | undefined }>('vantage_styles', async ({ address, publish }) => {
      if (address === undefined) {
        if (publish !== undefined) return text('name the style to publish: address is its document, workspace/document', true);
        const styles = await publishedStyles(ctx, p.orgId);
        return text(styles.length ? ['published styles; name one in a deck as style: <address>, or read its editions with address:', ...styles.map((s) => `  ${s.address}@${s.edition}  ${s.title}${s.note ? `  ${s.note}` : ''}`)].join('\n') : 'no style is published yet; a style is a document with a style: block, published with address and publish: "<note>" (guide#styles)');
      }
      if (publish === undefined) {
        const at = editionAddress(address);
        if (!at) return text('a style or a page template is named by its document, workspace/document', true);
        const { d } = await doc(at.workspace, at.document, 'viewer');
        const eds = await editionsOf(ctx.db, d.id);
        return text(eds.map((e) => `${address}@${e.edition}  ${e.publishedAt}  ${e.note || '(no note)'}`).join('\n') || `${address} has no edition yet; publish its head with publish: "<note>"`);
      }
      if ((await publishedAs(ctx, p, address)) === 'template') {
        const e = await publishEdition(ctx, p, 'template', address, publish);
        return text(`published ${address}@${e.edition}; a page names it as template: ${address}, and vantage_outline page-templates lists it for every space it reaches`);
      }
      const e = await publishStyle(ctx, p, address, publish);
      const impact = await styleImpact(ctx, p.orgId, address);
      const lines = impact.decks.map((dk) => (dk.problems.length ? `${dk.address}: ${dk.problems.length} problem(s)\n  ${dk.problems.join('\n  ')}` : `${dk.address}: fits`));
      return text([`published ${address}@${e.edition}`, impact.decks.length ? 'decks that follow it:' : 'no deck follows it yet', ...lines, ...(impact.more ? [`and ${impact.more} more decks not rechecked`] : [])].join('\n'));
    }),
  );

  server.registerTool(
    'vantage_deck_from',
    {
      description: 'Write a deck from what was published (guide#deck-slides): a status edition, status/<scope> or status/<scope>@<n>; an Orrery report, report:<source>/<key>, read through an Orrery source of the space; or the Goals place, goals/<cut> or goals/<cut>#<year>, one slide of its picture as you see it today. A report\'s blocks stay bound to its data sets. Writes the deck view and its page into the document; edit it like any deck.',
      inputSchema: { from: z.string(), to: z.string().describe('The document, workspace/document; made when missing'), view: z.string().optional().describe('The deck view id; default from its title') },
    },
    guarded<{ from: string; to: string; view?: string | undefined }>('vantage_deck_from', async ({ from, to, view }) => {
      const r = await writeDeckFrom(ctx, p, from, to, view);
      return text(r.text, r.isError);
    }),
  );

  server.registerTool(
    'vantage_board',
    {
      description: 'Turn part of a whiteboard into work or into a diagram (guide#whiteboard). items: files the notes you name as items of a kind, each linked to its note, which shows its live state. diagram: makes a diagram of the marks you name and the arrows among them, in the same space, and puts it on the board. Write the board itself (notes, shapes, text, pictures, arrows) as you write any YAML.',
      inputSchema: {
        board: z.string().describe('The board, workspace/document'),
        do: z.enum(['items', 'diagram']),
        marks: z.array(z.string()).max(2000).optional().describe('Ids of the marks; for a diagram, every note and shape when absent'),
        kind: z.string().optional().describe('items: the kind to file them as, workspace/name'),
        title: z.string().optional().describe('diagram: its title'),
        view: z.string().optional().describe('The board view, when the document holds more than one'),
      },
    },
    guarded<{ board: string; do: 'items' | 'diagram'; marks?: string[] | undefined; kind?: string | undefined; title?: string | undefined; view?: string | undefined }>('vantage_board', async (args) => {
      const [space, slug] = args.board.split('/');
      if (!space || !slug) return text('board is workspace/document', true);
      const { d } = await doc(space, slug, 'author');
      const at = { document: d, space };
      if (args.do === 'diagram') {
        const r = await boardToDiagram(ctx, p, at, args);
        return text(`${r.address} made: ${r.boxes} boxes, ${r.relations} relations; it is on the board now\n${r.url}`);
      }
      if (!args.marks?.length || !args.kind) return text('items needs marks, the ids of the notes, and kind, workspace/name', true);
      const r = await notesToItems(ctx, p, at, { view: args.view, notes: args.marks, kind: args.kind });
      return text([...r.items.map((i) => `${i.note} is [${i.key} (${i.title})](${i.url})`), ...(r.already.length ? [`already items: ${r.already.join(', ')}`] : [])].join('\n'));
    }),
  );

  server.registerTool(
    'vantage_diff',
    { description: 'Unified diff between two versions; defaults to the head and its parent.', inputSchema: { ...ref, from: z.string().optional(), to: z.string().optional() } },
    guarded<Ref & { from?: string | undefined; to?: string | undefined }>('vantage_diff', async (args) => {
      const { d } = await doc(args.workspace, args.document, 'viewer');
      const to = args.to ? await versionById(ctx.db, args.to) : await headVersion(ctx.db, d);
      if (!to || to.document_id !== d.id) return text('version not found', true);
      const from = args.from ? await versionById(ctx.db, args.from) : to.parent_id ? await versionById(ctx.db, to.parent_id) : undefined;
      if (from && from.document_id !== d.id) return text('version not found', true);
      return text(unifiedDiff(from ? `version ${from.id}` : 'empty', from?.yaml ?? '', `version ${to.id}`, to.yaml));
    }),
  );
}
