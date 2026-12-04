/**
 * One verb for who may read what inside a workspace (VAN-2012): show it,
 * restrict a thing to named readers or open it again, mark a thing
 * sensitive or clear the mark, set the patterns the save guard looks for,
 * and pass a held version. The MCP tool and the REST route both call it.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { requireWorkspace } from '../authz.ts';
import { badRequest, notFound } from '../http.ts';
import { accessLines, markSensitive, namedReaders, resolveTarget, restrict, shownDocument, unrestrict } from './narrowing.ts';
import { heldIn, passHeld, patternNames, setPatterns, SHAPES } from './guard.ts';

export const ACTS = ['show', 'restrict', 'open', 'mark', 'unmark', 'patterns', 'pass'] as const;
export type Act = (typeof ACTS)[number];

export interface AccessArgs {
  readonly act: Act;
  /** `workspace`, `workspace/document`, `workspace/document/pages/x.md`, or with `#heading`. */
  readonly address: string;
  /** A folder's path from the top, `Plans / 2027`, in the workspace the address names. */
  readonly folder?: string | undefined;
  /** With restrict: emails of people who have signed in, or `team:<slug>`. */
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
    case 'restrict': {
      if (!a.readers?.length) throw badRequest('restrict names its readers: emails of people who have signed in, or team:<slug>; you are always one of them');
      const t = await resolveTarget(ctx, p, a);
      return restrict(ctx, p, t, await namedReaders(ctx.db, p.orgId, a.readers));
    }
    case 'open':
      return unrestrict(ctx, p, await resolveTarget(ctx, p, a));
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

const workspaceOf = (address: string): string => address.split('/')[0] ?? address;

async function show(ctx: AppContext, p: Principal, address: string): Promise<string> {
  const ws = await requireWorkspace(ctx.db, p, workspaceOf(address), 'author');
  const lines = [`${ws.slug}: who reads what (VAN-2012)`, ...(await accessLines(ctx.db, p.orgId, ws.id)).map((l) => `  ${l}`)];
  if (lines.length === 1) lines.push('  nothing is restricted or marked sensitive');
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
