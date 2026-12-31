/**
 * A space's coverage as text (VAN-0004), at `<space>#coverage`: how much of
 * its estate is documented, fresh, and owned, then each thing with what it
 * lacks. `vantage_patch` on the same address names who answers for one.
 */
import type { Edit } from '@vantage/mcp';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { personLabels } from '../auth/people.ts';
import type { Surface } from '../audit.ts';
import { requireWorkspace } from '../authz.ts';
import { maybe } from '../db/db.ts';
import { dayOf } from '../day.ts';
import { badRequest, HttpError } from '../http.ts';
import type { ChangeResult } from '../text/change.ts';
import { coverageOf, type Coverage, type Lacks, type Thing } from './measure.ts';
import { nameOwner } from './owner.ts';

/** The address an owner is named at. */
const EDIT = /^([^/#]+)#coverage$/;

/** The parts, in words: "31 of 40 boxes and repositories". */
export const shares = (c: Pick<Coverage, 'parts' | 'documented' | 'fresh' | 'owned'>): string => `${c.documented} of ${c.parts} boxes and repositories have a page, ${c.fresh} a fresh one, and ${c.owned} an owner`;

const words = (x: Lacks): string => [...(x.page ? ['no page'] : []), ...(x.evidence ? ['no evidence'] : []), ...(x.one ? [`only ${x.one} changed it`] : [])].join(', ');

export async function coverageText(ctx: AppContext, p: Principal, slug: string): Promise<string> {
  const ws = await requireWorkspace(ctx.db, p, slug, 'viewer');
  const c = await coverageOf(ctx.dbRead, ws.id);
  // A document no run has read yet can hold what the count would find.
  if (!c && (await maybe(ctx.dbRead, 'select 1 from documents d where d.workspace_id = $1 and d.head_version_id is not null and not exists (select 1 from document_things t where t.document_id = d.id) limit 1', [ws.id]))) return `${ws.slug} is not counted yet: Vantage counts it in its next look for insights, after the next change to an item or tonight`;
  if (!c) return `${ws.slug} holds no system's diagram and no repository, so there is nothing to document`;
  const labels = await personLabels(ctx.dbRead, c.things.map((t) => (t.owner?.kind === 'user' ? t.owner.id : null)));
  const owner = (t: Thing): string => (!t.owner ? 'nobody owns it' : t.owner.kind === 'team' ? 'a team owns it' : `${labels.get(t.owner.id) ?? 'someone'} owns it`);
  const lines = c.things.flatMap((t) => {
    if (t.kind !== 'diagram') return [`  ${t.kind} ${t.kind === 'area' ? `scopes/${t.key}` : t.key}  ${[owner(t), words(t)].filter(Boolean).join('; ')}`];
    return [`  diagram ${t.address}  ${t.boxes} boxes; ${owner(t)}`, ...t.gaps.map((g) => `    ${t.address}#${g.id}  ${g.name}: ${words(g)}`)];
  });
  return [`${ws.slug}: ${c.parts ? shares(c) : 'no box of a system and no repository to document'}`, ...lines, `Name an owner: vantage_patch { address: ${ws.slug}#coverage, op: set, path: <document or repository>, value: <email or me> } (guide#dark-spots).`].join('\n');
}

/** Whether an edit names who answers for a thing of a space. */
export const isOwnerEdit = (e: Pick<Edit, 'address'>): boolean => EDIT.test(e.address.trim());

/** Names the owner each edit gives. */
export async function patchOwners(ctx: AppContext, p: Principal, edits: readonly Edit[], surface: Surface): Promise<ChangeResult[]> {
  const out: ChangeResult[] = [];
  for (const e of edits) {
    const address = e.address.trim();
    try {
      const value = e.value ?? e.new;
      if (e.op !== 'set' || !e.path || typeof value !== 'string') throw badRequest(`${address} takes { op: set, path: <document or repository>, value: an email or me }`);
      const ws = await requireWorkspace(ctx.db, p, EDIT.exec(address)![1]!, 'author');
      const thing = (await coverageOf(ctx.db, ws.id))?.things.find((t) => (t.kind === 'repository' && t.key === e.path) || (t.kind === 'diagram' && t.address === `${ws.slug}/${e.path}`));
      if (!thing) throw badRequest(`${ws.slug}#coverage lists no diagram or repository ${e.path}`);
      await nameOwner(ctx, p, { thing, workspaceId: ws.id, workspace: ws.slug, scope: ws.scope, apart: ws.level === 'restricted' }, value, surface);
      out.push({ address, status: 'saved', message: `${value === 'me' ? 'You answer' : `${value} answers`} for ${thing.name} since ${dayOf()}` });
    } catch (err) {
      if (!(err instanceof HttpError) || err.status >= 500) throw err;
      out.push({ address, status: 'refused', message: err.message });
    }
  }
  return out;
}
