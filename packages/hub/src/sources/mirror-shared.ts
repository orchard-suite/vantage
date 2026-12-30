/**
 * A workflow several tracker projects share becomes one base their kinds
 * build on (VAN-3179 point 4). The base is a kind of its own, named by the
 * workflow (`sharedSlug`), on the nearest shipped base, drawn once. The
 * run that first finds a second project with the same workflow makes it in
 * its own space; each project's kind moves onto it on its own run, so a fix
 * to the shared flow reaches every team on it. A project whose workflow
 * changes moves off it on its next run, and the base it left shows as
 * unused setup once nothing builds on it.
 */
import { drawnMoves } from '../tracking/proof-shows.ts';
import { parseDocument } from 'yaml';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { maybe } from '../db/db.ts';
import { HttpError } from '../http.ts';
import { saveDocument } from '../documents/save.ts';
import { shippedDef, type KindRow } from '../tracking/kinds.ts';
import { writeSteps } from '../tracking/kind-whole.ts';
import { flowSignature, sharedSlug, type Landing } from './mirror-base.ts';
import { drawsOwn, stepsOfWorkflow, WORKFLOW_VIEW, type Workflow } from './mirror-workflow.ts';

/** Where a project's workflow lands: the kind that holds it for several projects, and the other kinds on the same workflow; none when no other project has it. */
export interface Shared {
  readonly kind: KindRow;
  readonly others: readonly string[];
}

/** The kinds of the organization that draw this workflow, or build on the kind that holds it, other than this one. */
async function onFlow(ctx: AppContext, kind: KindRow, signature: string, held: KindRow | undefined): Promise<string[]> {
  const rows = await ctx.db.query<KindRow>("select k.* from item_kinds k join documents d on d.id = k.document_id where k.org_id = $1 and k.id <> $2 and (k.definition ->> 'baseId' = $3 or k.definition -> 'drawnIn' ->> 'changed' = 'true' or k.definition -> 'drawnIn' ->> 'view' = $4) order by k.address", [kind.org_id, kind.id, held?.id ?? '', WORKFLOW_VIEW]);
  // A free kind that draws a move by name holds a rule of its owner's, which no shared workflow has.
  const same = (d: KindRow['definition']): boolean => (!d.free || drawnMoves(d).every((m) => m.free)) && flowSignature(d.base ?? '', d.states, d.free ? undefined : drawnMoves(d)) === signature;
  return rows.filter((k) => k.id !== held?.id && ((held && k.definition.baseId === held.id) || (drawsOwn(k) && same(k.definition)))).map((k) => k.address);
}

/** The kind's YAML: the shared workflow on its shipped base. */
function sharedText(w: Workflow, landing: Landing, kind: KindRow['definition'], name: string): string {
  const base = shippedDef(landing.base);
  // The labels its moves ask for or set, which every kind on it has under the same name.
  const named = new Set((w.moves ?? []).flatMap((m) => [...Object.keys(m.set ?? {}), ...[...(m.needs ?? []), ...(m.form ?? [])].flatMap((n) => n.split('|')).flatMap((n) => (n.startsWith('label:') ? [n.slice(6)] : []))]));
  const labels = kind.labels.filter((l) => named.has(l.name) && !base.labels.some((b) => b.name === l.name && b.type === l.type)).map(({ required: _, ...l }) => l);
  const text = parseDocument(`title: ${JSON.stringify(name)}\n`);
  text.set('description', `The workflow several tracker projects share (VAN-3179). Each project's kind builds on it, so a change here reaches every one of them.`);
  text.set('kind', text.createNode({ name, base: landing.base, ...(Object.keys(w.roles ?? {}).length ? { roles: w.roles } : {}), ...(labels.length ? { labels } : {}) }));
  writeSteps(text, base, stepsOfWorkflow(w));
  return text.toString();
}

/**
 * The kind that holds this workflow for every project on it: the one the
 * hub made before, or a new one in this kind's space once another project's
 * kind draws the same workflow. Undefined while no other project has it.
 */
export async function sharedFlow(ctx: AppContext, p: Principal, kind: KindRow, w: Workflow, landing: Landing): Promise<Shared | undefined> {
  const signature = flowSignature(landing.base, w.states, w.moves);
  const slug = sharedSlug(signature);
  const held = await maybe<KindRow>(ctx.db, "select k.* from item_kinds k join documents d on d.id = k.document_id where k.org_id = $1 and k.address like '%/' || $2 order by k.address limit 1", [kind.org_id, slug]);
  const others = await onFlow(ctx, kind, signature, held);
  if (held) return { kind: held, others };
  if (!others.length) return undefined;
  const name = `${kind.definition.name} workflow`;
  const r = await saveDocument(ctx, {
    orgId: kind.org_id,
    workspaceId: kind.workspace_id,
    name,
    slug,
    yaml: sharedText(w, landing, kind.definition, name),
    message: `the workflow ${[kind.address, ...others].join(', ')} share, as one base`,
    authorUserId: p.userId.startsWith('connector:') ? null : p.userId,
    writer: p,
    who: p.userId,
    surface: p.surface,
  });
  if (r.status === 'conflict') throw new HttpError(409, `the shared workflow ${slug} changed while the mirror made it; the next run builds on it`);
  const made = await maybe<KindRow>(ctx.db, 'select * from item_kinds where document_id = $1', [r.document.id]);
  if (!made) throw new HttpError(409, `the shared workflow ${slug} saved, but the hub holds no kind for it`);
  return { kind: made, others };
}
