/**
 * One verb for who may read what inside a workspace (VAN-2012): show it,
 * mark a thing sensitive or clear the mark, set the patterns the save guard
 * looks for, and pass a held version. The MCP tool and the REST route both
 * call it. No single thing is narrowed to named readers any more (VAN-2033
 * point 8): restrict and open answer with the areas that took their place.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { requireWorkspace } from '../authz.ts';
import { badRequest, notFound } from '../http.ts';
import { accessLines, markSensitive, resolveTarget, shownDocument } from './narrowing.ts';
import { heldIn, passHeld, patternNames, setPatterns, SHAPES } from './guard.ts';

export const ACTS = ['show', 'restrict', 'open', 'mark', 'unmark', 'patterns', 'pass'] as const;
export type Act = (typeof ACTS)[number];

export interface AccessArgs {
  readonly act: Act;
  /** `workspace`, `workspace/document`, `workspace/document/pages/x.md`, or with `#heading`. */
  readonly address: string;
  /** A folder's path from the top, `Plans / 2027`, in the workspace the address names. */
  readonly folder?: string | undefined;
  /** Named readers, from when restrict narrowed a thing; restrict now answers with areas, so nothing reads them. */
  readonly readers?: readonly string[] | undefined;
  /** With patterns: the workspace's whole list; words, regular expressions, or shapes by name. */
  readonly patterns?: readonly string[] | undefined;
  /** With pass: the held version. */
  readonly version?: string | undefined;
}

export async function accessVerb(ctx: AppContext, p: Principal, a: AccessArgs): Promise<string> {
  switch (a.act) {
    case 'show':
      return show(ctx, p, a.address);
    case 'restrict':
    case 'open':
      throw badRequest(RETIRED);
    case 'mark':
    case 'unmark':
      return markSensitive(ctx, p, await resolveTarget(ctx, p, a), a.act === 'mark');
    case 'patterns': {
      if (!a.patterns) throw badRequest('patterns takes the whole list; an empty list turns the guard off');
      const ws = await requireWorkspace(ctx.db, p, workspaceOf(a.address), 'author');
      const kept = await setPatterns(ctx, p, ws, a.patterns);
      return kept.length ? `${ws.slug} holds a save that adds a line matching any of ${kept.length} patterns until a steward passes it` : `${ws.slug} has no patterns; no save is held`;
    }
    case 'pass': {
      const [wsSlug, docSlug] = a.address.split('/');
      if (!docSlug || !a.version) throw badRequest('pass names a document, workspace/document, and the held version');
      const ws = await requireWorkspace(ctx.db, p, wsSlug!, 'author');
      const doc = await shownDocument(ctx.db, p, ws.id, docSlug);
      if (!doc) throw notFound(`document ${a.address}`);
      const n = await passHeld(ctx, p, doc, a.version);
      return `passed ${n === 1 ? 'version' : `${n} versions up to`} ${a.version} of ${ws.slug}/${doc.slug}; bundle readers read it now`;
    }
  }
}

/** What restrict and open answer: where a thing few may read goes now. */
const RETIRED = "no single thing is narrowed to named readers any more (VAN-2033): what few may read sits in an area of its space, named for what it protects, and the area clears its readers. Make the area with vantage_workspaces action area (slug the space, area its name, members the people it clears, steward who moves things out), then vantage_move the thing into it; an item goes with vantage_item area. A section that few may read becomes a page of its own there. To keep a thing out of every bundle, mark it sensitive";

const workspaceOf = (address: string): string => address.split('/')[0] ?? address;

async function show(ctx: AppContext, p: Principal, address: string): Promise<string> {
  const ws = await requireWorkspace(ctx.db, p, workspaceOf(address), 'author');
  const lines = [`${ws.slug}: who reads what (VAN-2012)`, ...(await accessLines(ctx.db, p.orgId, ws.id)).map((l) => `  ${l}`)];
  if (lines.length === 1) lines.push('  nothing is marked sensitive');
  const patterns = await patternNames(ctx.db, ws.id);
  lines.push('', patterns.length ? `patterns: ${patterns.join('  ')}` : `patterns: none; shapes by name: ${Object.entries(SHAPES).map(([k, v]) => `${k} (${v.about})`).join(', ')}`);
  const held = await heldIn(ctx.db, ws.id);
  if (held.length) {
    lines.push('', `held (${held.length}); pass one with act: pass:`);
    for (const h of held) {
      lines.push(`  ${ws.slug}/${h.document} version ${h.versionId}, held ${h.heldAt}; readers keep ${h.passedVersionId ?? 'nothing yet'}`);
      for (const m of h.matches.slice(0, 5)) lines.push(`    ${m.place}:${m.line} matches ${m.pattern}: ${m.text}`);
      if (h.matches.length > 5) lines.push(`    and ${h.matches.length - 5} more`);
    }
  }
  return lines.join('\n');
}
