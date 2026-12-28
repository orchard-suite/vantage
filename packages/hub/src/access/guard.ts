/**
 * The guard for what changes (VAN-2012). A workspace names what counts as
 * sensitive in its text: its own words and patterns, and the shapes the
 * hub knows by name. A save that adds a matching line holds its version
 * from bundle readers (VAN-3049), who keep the last version passed, until
 * a steward passes it. The steward reads what matched and where.
 */
import { queueBundleNotices } from '../bundles/notify.ts';
import { workspaceById } from '../workspace-by-id.ts';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { audit } from '../audit.ts';
import { badRequest, notFound } from '../http.ts';
import { readAttachments, type Attachment } from '../documents/assets.ts';
import type { DocumentRow } from '../documents/repo.ts';

/** The shapes a workspace may name instead of writing a pattern. */
export const SHAPES: Readonly<Record<string, { readonly about: string; readonly source: string }>> = {
  '@ip': { about: 'an IPv4 address', source: String.raw`\b(?:\d{1,3}\.){3}\d{1,3}\b` },
  '@email': { about: 'an email address', source: String.raw`\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b` },
  '@host': { about: 'a host name under a domain', source: String.raw`\b[a-z0-9-]+(?:\.[a-z0-9-]+){2,}\b` },
  '@secret': { about: 'a key or token shape: a long run of letters and digits, or a known prefix', source: String.raw`\b(?:sk|pk|ghp|gho|xox[abp]|AKIA)[-_A-Za-z0-9]{12,}\b|\b[A-Za-z0-9+/_-]{40,}\b` },
};

const MAX_PATTERNS = 50;
const MAX_LENGTH = 200;

export interface Pattern {
  /** As the workspace wrote it: a shape's name, or the pattern's own text. */
  readonly name: string;
  readonly re: RegExp;
}

/** One line a save added that a pattern matched. */
export interface Match {
  readonly pattern: string;
  /** `pages/x.md`, or the document's own text. */
  readonly place: string;
  readonly line: number;
  readonly text: string;
}

function compile(name: string): Pattern {
  const shape = SHAPES[name];
  if (name.startsWith('@') && !shape) throw badRequest(`${name} is not a shape the hub knows; the shapes are ${Object.keys(SHAPES).join(', ')}`);
  try {
    return { name, re: new RegExp(shape ? shape.source : name, 'i') };
  } catch (err) {
    throw badRequest(`${name} is not a pattern: ${(err as Error).message}`);
  }
}

/** A workspace's patterns, as it wrote them; none for most. */
export async function patternNames(db: Db, workspaceId: string): Promise<string[]> {
  const p = (await workspaceById(db, workspaceId))?.settings['sensitivePatterns'];
  return Array.isArray(p) ? p.filter((x): x is string => typeof x === 'string') : [];
}

/** Sets a workspace's patterns, each checked; an empty list turns the guard off. */
export async function setPatterns(ctx: AppContext, p: Principal, workspace: { id: string; slug: string }, names: readonly string[]): Promise<string[]> {
  if (names.length > MAX_PATTERNS) throw badRequest(`a space names at most ${MAX_PATTERNS} patterns`);
  const kept = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
  for (const n of kept) {
    if (n.length > MAX_LENGTH) throw badRequest(`a pattern is at most ${MAX_LENGTH} characters`);
    compile(n);
  }
  await ctx.db.query("update workspaces set settings = jsonb_set(settings, '{sensitivePatterns}', $2::jsonb) where id = $1", [workspace.id, JSON.stringify(kept)]);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'access.patterns', surface: p.surface, target: `workspace:${workspace.id}`, details: { patterns: kept.length } });
  return kept;
}

/** The lines `after` has that `before` did not, numbered as in `after`. */
function added(before: string, after: string): { line: number; text: string }[] {
  const had = new Map<string, number>();
  for (const l of before.split('\n')) had.set(l, (had.get(l) ?? 0) + 1);
  const out: { line: number; text: string }[] = [];
  after.split('\n').forEach((l, i) => {
    const n = had.get(l) ?? 0;
    if (n > 0) had.set(l, n - 1);
    else if (l.trim()) out.push({ line: i + 1, text: l });
  });
  return out;
}

/** What a save adds that the patterns match: in the document's text and in each page. */
export function matchesIn(patterns: readonly Pattern[], before: Readonly<Record<string, string>>, after: Readonly<Record<string, string>>): Match[] {
  const out: Match[] = [];
  for (const [place, text] of Object.entries(after)) {
    for (const l of added(before[place] ?? '', text)) {
      const hit = patterns.find((p) => p.re.test(l.text));
      if (hit) out.push({ pattern: hit.name, place, line: l.line, text: l.text.trim().slice(0, 300) });
    }
  }
  return out;
}

const TEXT = 'text';
const PAGE = /\.md$/i;

async function texts(ctx: AppContext, orgId: string, yaml: string, attachments: readonly Attachment[]): Promise<Record<string, string>> {
  const out: Record<string, string> = { [TEXT]: yaml };
  for (const [path, bytes] of Object.entries(await readAttachments(ctx, orgId, attachments.filter((a) => PAGE.test(a.path))))) out[path] = new TextDecoder().decode(bytes);
  return out;
}

/**
 * Holds a version a save just made when it adds a match. Bundle readers keep
 * the version before: the head it followed when that was passed, else the
 * version that head was held back to.
 */
export async function holdIfSensitive(ctx: AppContext, db: Db, doc: Pick<DocumentRow, 'id' | 'org_id' | 'workspace_id'>, version: { id: string; yaml: string; attachments: readonly Attachment[] }, before: { id: string; yaml: string; attachments: readonly Attachment[] } | undefined): Promise<Match[]> {
  const names = await patternNames(db, doc.workspace_id);
  if (!names.length) return [];
  const patterns = names.map(compile);
  const matches = matchesIn(patterns, before ? await texts(ctx, doc.org_id, before.yaml, before.attachments) : {}, await texts(ctx, doc.org_id, version.yaml, version.attachments));
  if (!matches.length) return [];
  const passed = before ? await passedVersion(db, doc.id, before.id) : null;
  await db.query('insert into held_versions (org_id, workspace_id, document_id, version_id, passed_version_id, matches) values ($1, $2, $3, $4, $5, $6)', [doc.org_id, doc.workspace_id, doc.id, version.id, passed, JSON.stringify(matches)]);
  ctx.log.info('access.held', { documentId: doc.id, versionId: version.id, passedVersionId: passed, matches: matches.length });
  return matches;
}

/** The version bundle readers read, given the one that is head: itself unless it is held, else the one it was held back to; null when none was ever passed. */
export async function passedVersion(db: Db, documentId: string, headId: string): Promise<string | null> {
  const held = await db.query<{ passed: string | null }>('select passed_version_id as passed from held_versions where document_id = $1 and version_id = $2 and passed_at is null', [documentId, headId]);
  return held.length ? held[0]!.passed : headId;
}

export interface HeldVersion {
  readonly documentId: string;
  readonly document: string;
  readonly versionId: string;
  readonly passedVersionId: string | null;
  readonly matches: readonly Match[];
  readonly heldAt: string;
}

/** The versions held in a workspace and not yet passed, newest first. */
export async function heldIn(db: Db, workspaceId: string): Promise<HeldVersion[]> {
  const rows = await db.query<{ document_id: string; slug: string; version_id: string; passed_version_id: string | null; matches: Match[]; held_at: Date }>(
    `select h.document_id, d.slug, h.version_id, h.passed_version_id, h.matches, h.held_at
       from held_versions h join documents d on d.id = h.document_id
      where h.workspace_id = $1 and h.passed_at is null order by h.held_at desc limit 200`,
    [workspaceId],
  );
  return rows.map((r) => ({ documentId: r.document_id, document: r.slug, versionId: r.version_id, passedVersionId: r.passed_version_id, matches: r.matches, heldAt: new Date(r.held_at).toISOString() }));
}

/** A steward passes a held version: bundle readers read it from now on. A version a later one replaced is passed with it. */
export async function passHeld(ctx: AppContext, p: Principal, doc: Pick<DocumentRow, 'id' | 'org_id' | 'slug'>, versionId: string): Promise<number> {
  // One statement: the time it was held is finer in the database than a Date, and read out it would fall before itself.
  const rows = await ctx.db.query<{ version_id: string }>(
    `update held_versions set passed_by = $3, passed_at = now() where document_id = $1 and passed_at is null
        and held_at <= (select h.held_at from held_versions h where h.document_id = $1 and h.version_id = $2 and h.passed_at is null) returning version_id`,
    [doc.id, versionId, p.userId],
  );
  if (!rows.length) throw notFound('held version');
  // A version held after it now falls back to this one.
  await ctx.db.query('update held_versions set passed_version_id = $2 where document_id = $1 and passed_at is null', [doc.id, versionId]);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'access.pass', surface: p.surface, target: `document:${doc.id}`, details: { versionId, passed: rows.length } });
  // Bundle readers now read the passed version, so those who follow it hear of it.
  const ws = (await ctx.db.query<{ workspace_id: string }>('select workspace_id from documents where id = $1', [doc.id]))[0];
  if (ws) await queueBundleNotices(ctx.db, { id: doc.id, org_id: doc.org_id, workspace_id: ws.workspace_id });
  return rows.length;
}
