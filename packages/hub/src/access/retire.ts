/**
 * Narrowing retires (VAN-2033 points 8 and 10): each thing narrowed to
 * named people moves once into an area of its space, with the same people
 * cleared, and no single thing is narrowed again. It runs with the
 * migrations, and finds nothing to do once it has run.
 *
 * A narrowing whose readers are everyone who reads its space already keeps
 * nothing from anyone, so it is lifted where it stands. Any other moves
 * into the area of its space that clears exactly its readers, made when
 * there is none, under the next name of the estate's list that the space
 * has not used: a folder's documents and a document move whole, keeping
 * their folder's path; a page or a section becomes a document of its own
 * in the area, and its old place reads as a link only the cleared can
 * follow. The space's owner is told once what moved and where. A narrowing
 * with nowhere to go (a person's own space whose readers are not only its
 * person, or a space whose names are all taken) stays as it is and is
 * logged, so nobody can read what they could not before.
 */
import { parse } from 'yaml';
import { sectionText } from '@vantage/render';
import type { AppContext } from '../context.ts';
import { maybe } from '../db/db.ts';
import { audit } from '../audit.ts';
import { RESTRICTED, type WorkspaceRow } from '../authz.ts';
import { documentById, headVersion } from '../documents/repo.ts';
import { folderTree, foldersOf } from '../documents/folders.ts';
import { incomingFiles, pageFiles, readPage } from '../documents/pages.ts';
import { saveDocument } from '../documents/save.ts';
import { notifyPerson } from '../notify/notify.ts';
import { setRole } from '../workspace-members.ts';
import { areaNames, makeArea } from '../areas/space-area.ts';
import { carryDocument, type Carrier } from '../areas/carry.ts';
import { refreshAfter, type NamedReader } from './narrowing.ts';

interface Narrowed {
  readonly org_id: string;
  readonly workspace_id: string;
  readonly target_kind: 'folder' | 'document' | 'page' | 'section';
  readonly target_id: string;
  readonly readers: NamedReader[];
  readonly set_by: string;
}

/** What the retirement did, for the migration's line. */
export interface Retired {
  readonly lifted: number;
  readonly moved: number;
  readonly left: number;
}

const ORDER = { folder: 0, document: 1, page: 2, section: 3 } as const;
const key = (r: NamedReader): string => `${r.kind}:${r.id}`;

/** Moves every narrowed thing into an area of its space, or lifts a narrowing that keeps nothing from anyone. */
export async function retireNarrowing(ctx: AppContext): Promise<Retired> {
  const rows = (await ctx.db.query<Narrowed>('select org_id, workspace_id, target_kind, target_id, readers, set_by from restrictions')).sort((a, b) => ORDER[a.target_kind] - ORDER[b.target_kind]);
  let lifted = 0;
  let moved = 0;
  let left = 0;
  const told = new Map<string, string[]>();
  for (const r of rows) {
    const space = (await maybe<WorkspaceRow>(ctx.db, 'select * from workspaces where id = $1', [r.workspace_id]))!;
    const readers = new Set(r.readers.map(key));
    const base = await spaceReaders(ctx, space);
    if (base.every((x) => readers.has(x))) {
      await drop(ctx, r, 'lifted: its readers are everyone who reads its space');
      lifted++;
      continue;
    }
    const area = space.kind === 'team' ? await areaFor(ctx, space, r) : undefined;
    if (!area) {
      ctx.log.warn('narrowing.left', { workspaceId: space.id, kind: r.target_kind, id: r.target_id, why: space.kind === 'team' ? "every name of the estate's list is taken in its space" : 'a narrowing in a space that has no areas of its own' });
      left++;
      continue;
    }
    const by: Carrier = { orgId: r.org_id, userId: r.set_by, who: 'hub', surface: 'api', why: 'narrowing retired (VAN-2033)' };
    const what = await carry(ctx, by, r, space, area);
    await drop(ctx, r, `moved to ${area.slug}`);
    told.set(space.id, [...(told.get(space.id) ?? []), `${what} is in ${area.slug}, ${space.slug}'s ${area.area_name} area`]);
    moved++;
  }
  for (const [spaceId, lines] of told) await tellOwner(ctx, spaceId, lines);
  return { lifted, moved, left };
}

/** Everyone who reads a space, as named readers: its owner and each person and team granted; the whole organization when it is granted. */
async function spaceReaders(ctx: AppContext, space: WorkspaceRow): Promise<string[]> {
  const grants = await ctx.db.query<{ subject_kind: string; subject_id: string }>('select subject_kind, subject_id from grants where workspace_id = $1', [space.id]);
  return [...(space.owner_user_id ? [`user:${space.owner_user_id}`] : []), ...grants.map((g) => (g.subject_kind === 'org' ? 'org:*' : `${g.subject_kind}:${g.subject_id}`))];
}

/** The area of the space that clears exactly these readers, or a new one under the next free name, each reader at the role the space gives them. */
async function areaFor(ctx: AppContext, space: WorkspaceRow, r: Narrowed): Promise<WorkspaceRow | undefined> {
  const want = [...new Set(r.readers.map(key))].sort().join(',');
  const areas = await ctx.db.query<WorkspaceRow>('select * from workspaces where area_of = $1 and disabled_at is null and owner_user_id is null and level = $2', [space.id, RESTRICTED]);
  for (const a of areas) {
    const cleared = (await ctx.db.query<{ k: string }>("select subject_kind || ':' || subject_id as k from grants where workspace_id = $1 order by 1", [a.id])).map((x) => x.k).join(',');
    if (cleared === want) return a;
  }
  const taken = new Set(areas.map((a) => a.area_name?.toLowerCase()));
  const name = (await areaNames(ctx.db, space.org_id)).find((n) => !taken.has(n.toLowerCase()));
  if (!name) return undefined;
  const steward = space.owner_user_id ?? r.set_by;
  const area = await makeArea(ctx, { orgId: space.org_id, userId: r.set_by, surface: 'api' }, space, name, steward);
  await ctx.db.transaction(async (tx) => {
    // The steward is cleared because the area needs one; with readers that do not name them, the set is the readers alone.
    if (!r.readers.some((x) => x.kind === 'user' && x.id === steward)) await tx.query("delete from grants where workspace_id = $1 and subject_kind = 'user' and subject_id = $2", [area.id, steward]);
    for (const x of r.readers) {
      const role = await maybe<{ role: 'viewer' | 'author' }>(tx, 'select role from grants where workspace_id = $1 and subject_kind = $2 and subject_id = $3', [space.id, x.kind, x.id]);
      await setRole(tx, area, x.kind, x.id, x.kind === 'user' && x.id === space.owner_user_id ? 'author' : (role?.role ?? 'viewer'));
    }
  });
  return area;
}

/** Carries one narrowed thing into the area, and says what it was. */
async function carry(ctx: AppContext, by: Carrier, r: Narrowed, space: WorkspaceRow, area: WorkspaceRow): Promise<string> {
  if (r.target_kind === 'folder') {
    const tree = folderTree(await foldersOf(ctx.db, space.id), r.target_id);
    const docs = await ctx.db.query<{ id: string }>('select id from documents where workspace_id = $1 and folder_id = any($2::text[])', [space.id, [...tree]]);
    for (const d of docs) await carryDocument(ctx, by, d.id, area);
    return `a folder's ${docs.length} documents`;
  }
  if (r.target_kind === 'document') {
    const doc = await documentById(ctx.db, r.target_id);
    if (doc && doc.workspace_id === space.id) await carryDocument(ctx, by, doc.id, area);
    return doc ? `${space.slug}/${doc.slug}` : 'a document';
  }
  return pageOut(ctx, r, area);
}

/** A narrowed page or section becomes a document of its own in the area; where it stood, a link only the cleared can follow. */
async function pageOut(ctx: AppContext, r: Narrowed, area: WorkspaceRow): Promise<string> {
  const section = r.target_kind === 'section' ? await maybe<{ name: string; home_id: string }>(ctx.db, 'select name, home_id from things where id = $1', [r.target_id]) : undefined;
  const page = await maybe<{ name: string; path: string | null; home_id: string }>(ctx.db, 'select name, path, home_id from things where id = $1', [section?.home_id ?? r.target_id]);
  const doc = page ? await documentById(ctx.db, page.home_id) : undefined;
  const head = doc ? await headVersion(ctx.db, doc) : undefined;
  const file = page?.path ?? page?.name ?? '';
  const text = head ? await readPage(ctx, head, file) : undefined;
  if (!doc || !head || text === undefined) return 'a page no longer there';
  const views = ((parse(head.yaml) as { views?: { id?: string; title?: string; file?: string }[] } | null)?.views ?? []).filter((v) => v.file === file);
  const cut = section ? sectionText(text, section.name) : undefined;
  if (section && !cut) return 'a section no longer there';
  const title = cut ? `${doc.name}: ${cut.heading.text}` : `${doc.name}: ${views[0]?.title ?? file}`;
  const yaml = `title: ${JSON.stringify(title)}\nviews:\n  - id: page\n    kind: doc\n    title: ${JSON.stringify(cut?.heading.text ?? views[0]?.title ?? 'Page')}\n    file: pages/page.md\n`;
  const made = await saveDocument(ctx, { orgId: r.org_id, workspaceId: area.id, name: title, yaml, files: incomingFiles(ctx, r.org_id, pageFiles({ 'pages/page.md': cut?.text ?? text })), authorUserId: null, placed: { carried: true }, who: 'hub', surface: 'api', message: 'narrowing retired (VAN-2033)' });
  if (made.status === 'conflict') throw new Error(`narrowing retired: ${title} did not save`);
  const link = `[${cut?.heading.text ?? title}](/w/${area.slug}/${made.document.slug})`;
  const stands = cut ? text.replace(cut.text, `${cut.text.split('\n')[0]}\n\nThis section is in ${link}.\n`) : `${text.split('\n')[0]?.startsWith('#') ? `${text.split('\n')[0]}\n\n` : ''}This page is in ${link}.\n`;
  await saveDocument(ctx, { orgId: r.org_id, workspaceId: doc.workspace_id, documentId: doc.id, yaml: head.yaml, files: incomingFiles(ctx, r.org_id, pageFiles({ [file]: stands })), authorUserId: null, who: 'hub', surface: 'api', message: 'narrowing retired (VAN-2033)' });
  return `${cut ? `the section ${cut.heading.text} of` : 'the page'} ${doc.slug}/${file}`;
}

async function drop(ctx: AppContext, r: Narrowed, how: string): Promise<void> {
  await ctx.db.transaction(async (tx) => {
    await tx.query('delete from restrictions where target_kind = $1 and target_id = $2', [r.target_kind, r.target_id]);
    await refreshAfter(tx, r.org_id, { kind: r.target_kind, id: r.target_id });
    await audit(tx, ctx.log, { orgId: r.org_id, who: 'hub', what: 'access.retired', surface: 'api', target: `workspace:${r.workspace_id}`, details: { kind: r.target_kind, id: r.target_id, readers: r.readers.length, how } });
  });
}

/** Tells the space's owner, once, what moved and where. */
async function tellOwner(ctx: AppContext, spaceId: string, lines: readonly string[]): Promise<void> {
  const space = await maybe<{ org_id: string; slug: string; owner_user_id: string | null }>(ctx.db, 'select org_id, slug, owner_user_id from workspaces where id = $1', [spaceId]);
  if (!space?.owner_user_id) return;
  const body = [`Nothing in a space is narrowed to named people any more (VAN-2033). What ${space.slug} kept narrowed moved into its areas, with the same people cleared:`, '', ...lines.map((l) => `- ${l}`)].join('\n');
  await (await notifyPerson(ctx, { orgId: space.org_id, workspaceId: spaceId, userId: space.owner_user_id, kind: 'review', title: `What ${space.slug} kept narrowed is in its areas now`, body, once: `narrowing-retired:${spaceId}` })).delivery;
}
