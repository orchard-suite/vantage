/**
 * Setting up how a kind's work flows (VAN-3062): a picture of a path not yet
 * saved, saving a path into the kind's own document, and a new kind from a
 * template or built on another kind (VAN-3179 point 3), never copied. Every save goes through the document save path, so the version
 * history, the check, and the kind's registration are the document's, and a
 * refusal comes back in its words. Only a workspace's authors change a flow.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import { CheckNameSchema, EvidenceEntrySchema, parseDocumentText, PROOF_ACTS, STATE_CLASSES } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal, who } from './common.ts';
import { requireWorkspace, requireWorkspaceById } from '../authz.ts';
import { kindNamed, kindOf, type KindDef, type KindRow } from '../tracking/kinds.ts';
import { asDrawn, asEntered, showsProof } from '../tracking/proof-shows.ts';
import { chooseProof } from '../tracking/register.ts';
import { requireLead } from '../leads.ts';
import { audit } from '../audit.ts';
import { actorOf } from '../tracking/write.ts';
import { kindImpact, type KindImpact } from '../setup/impact.ts';
import { baseOf } from '../setup/kind-diff.ts';
import { documentById, headVersion } from '../documents/repo.ts';
import { saveDocument } from '../documents/save.ts';
import { badRequest, HttpError, notFound } from '../http.ts';
import { lifecycleOf, specProblems, TEMPLATES, type FlowSpec } from '../flow/shape.ts';
import { newKindYaml, withFlow, withLifecycle, withProofAct, withStepSprout } from '../flow/write.ts';
import { editProblems, lifecycleFrom, type LifecycleEdit } from '../flow/lifecycle-edit.ts';
import { railSvg } from '../flow/svg.ts';
import { attachMoveAction } from '../flow/move-actions.ts';
import { bindType } from '../flow/type-actions.ts';

const StageBody = z.object({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/).max(60),
  text: z.string().min(1).max(80),
  description: z.string().max(300).optional(),
  entry: z.discriminatedUnion('by', [
    z.object({ by: z.literal('evidence'), evidence: z.array(EvidenceEntrySchema).max(10) }),
    z.object({ by: z.literal('approval'), role: z.string().max(40), approvers: z.array(z.string().max(200)).max(50), selfApprove: z.boolean(), sendBack: z.boolean() }),
  ]),
});
const FlowBody = z.object({ stages: z.array(StageBody).min(1).max(12) });
/** Any lifecycle, as its states and moves (lifecycle-edit.ts), in place of a delivery path's stages. */
const LifecycleBody = z.object({
  lifecycle: z.object({
    states: z.array(z.object({ id: z.string().max(60), text: z.string().max(80), class: z.enum(STATE_CLASSES), description: z.string().max(300).optional(), checks: z.array(CheckNameSchema).max(10).default([]) })).min(1).max(40),
    moves: z.array(z.object({ from: z.string().max(60), to: z.string().max(60), label: z.string().max(80), who: z.array(z.string().min(1).max(40)).max(10), by: z.enum(['people', 'agents', 'both']).default('both'), approval: z.boolean(), note: z.boolean() })).max(200),
  }),
});
const PreviewBody = z.union([FlowBody, LifecycleBody]);
const Version = { expectedVersion: z.string().min(1) };
const SaveBody = z.union([FlowBody.extend(Version), LifecycleBody.extend(Version)]);
const StepSproutBody = z.object({ button: z.string().max(40).optional(), instructions: z.string().max(4000).optional(), expectedVersion: z.string().min(1) });
const ProofBody = z.object({ proof: z.enum(PROOF_ACTS), expectedVersion: z.string().min(1).optional() }).strict();
const NewBody = z.union([
  z.object({ name: z.string().min(1).max(80), template: z.enum(TEMPLATES), approvers: z.array(z.string().max(200)).max(50).default([]) }).strict(),
  z.object({ name: z.string().min(1).max(80), base: z.string().min(1).max(200) }).strict(),
]);

/** The message a save of Sprout's work at a step leaves in the document's history. */
export const STEP_SPROUT_MESSAGE = "set Sprout's work at a step, on the flow page";

/** The message a save of what proof does leaves in the document's history. */
export const PROOF_MESSAGE = { moves: 'code that lands moves its items', shows: 'code that lands shows beside its items, and people move them' } as const;

/** The message a save of a flow leaves in the document's history. */
export const FLOW_MESSAGE = 'set how its work flows, in the flow editor';

export function flowRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  const kindOf = async (c: Parameters<typeof principal>[0]) => {
    const p = principal(c);
    const kind = await kindNamed(ctx.db, p.orgId, c.req.param('kind') ?? '');
    if (!kind) throw notFound('kind');
    const ws = await requireWorkspaceById(ctx.db, p, kind.workspace_id, 'author');
    return { p, kind, ws };
  };

  reg.add({ method: 'post', path: '/kinds/:kind/flow/preview', summary: "Draw a kind's flow as the editor holds it, unsaved: the picture, what keeps it from being saved, and what a save would touch: the items it moves or strands and the setup it breaks (VAN-3179)", tag: 'documents', params: ['kind'], body: { stages: 'the stages past in delivery, in order', lifecycle: 'in place of stages, any lifecycle: { states: [{ id, text, class, description? }], moves: [{ from, to, label, who, approval, note }] }' }, auth: 'author', responses: { '200': '{ svg, problems, impact?: { moves, stranded, breaks } }' } });
  app.post('/kinds/:kind/flow/preview', async (c) => {
    const { kind, ws } = await kindOf(c);
    const input = await body(c, PreviewBody);
    const workspaceSelf = selfOf(ws.settings);
    const base = await baseOf(ctx.db, kind.definition);
    if ('lifecycle' in input) {
      const e: LifecycleEdit = input.lifecycle;
      const w = lifecycleFrom(e, asDrawn(kind.definition));
      const problems = editProblems(e);
      const read = problems.length ? undefined : await flowImpact(ctx, kind, base, (yaml) => laid(kind, base, yaml, input));
      if (read?.refused) problems.push(read.refused);
      return c.json({ svg: railSvg({ ...asEntered(kind.definition, w), roles: kind.definition.roles, workspaceSelf }), problems, ...(read?.impact ? { impact: read.impact } : {}) });
    }
    const spec: FlowSpec = input;
    const w = lifecycleOf(spec, kind.definition.states);
    const problems = specProblems(spec);
    const impact = problems.length ? undefined : (await flowImpact(ctx, kind, base, (yaml) => laid(kind, base, yaml, spec)))?.impact;
    return c.json({ svg: railSvg({ ...asEntered(kind.definition, w), roles: { ...kind.definition.roles, ...w.roles }, workspaceSelf }), problems, ...(impact ? { impact } : {}) });
  });

  reg.add({ method: 'post', path: '/kinds/:kind/flow', summary: "Save a kind's flow into its own document as a new version: what its steps change from its base (or its lifecycle view, for a kind on none) and its gates' roles. 422 with the reason when the path or the save would break the kind", tag: 'documents', params: ['kind'], body: { stages: 'the stages past in delivery, in order', lifecycle: 'in place of stages, any lifecycle: { states, moves }, as preview takes it', expectedVersion: 'the version of the kind document the edit started from' }, auth: 'author', responses: { '200': 'saved or unchanged', '409': 'the document changed since; reload', '422': 'refused, with the reason' } });
  app.post('/kinds/:kind/flow', async (c) => {
    const { p, kind, ws } = await kindOf(c);
    const input = await body(c, SaveBody);
    const problems = 'lifecycle' in input ? editProblems(input.lifecycle) : specProblems(input);
    if (problems.length) throw new HttpError(422, problems.join(' '));
    if (!kind.document_id) throw new HttpError(422, `${kind.name} ships with the hub, and its flow is the hub's; a kind of your own, built on it, changes them`);
    const doc = await documentById(ctx.db, kind.document_id);
    const head = doc ? await headVersion(ctx.db, doc) : undefined;
    if (!doc || !head) throw notFound('document');
    const base = await baseOf(ctx.db, kind.definition);
    let yaml: string;
    try {
      yaml = laid(kind, base, head.yaml, input);
    } catch (err) {
      throw badRequest(err instanceof Error ? err.message : String(err));
    }
    const r = await saveDocument(ctx, { orgId: p.orgId, workspaceId: ws.id, documentId: doc.id, yaml, message: FLOW_MESSAGE, expectedVersionId: input.expectedVersion, authorUserId: p.userId, writer: p, who: who(p), surface: p.surface });
    ctx.log.info('flow.saved', { prefix: kind.address, documentId: doc.id, status: r.status, ...('lifecycle' in input ? { states: input.lifecycle.states.length, moves: input.lifecycle.moves.length } : { stages: input.stages.length }), by: p.userId });
    if (r.status === 'conflict') return c.json({ error: `${kind.address} changed while you edited it; reload to start from what it is now.` }, 409);
    return c.json({ status: r.status, version: r.version.id });
  });

  reg.add({ method: 'put', path: '/kinds/:kind/sprout/:state', summary: "Set Sprout's work at one step of a kind (VAN-5043 point 7): the step's button and how this program does the step, saved into the kind's document as a new version. Both empty takes the kind's own word off the step", tag: 'documents', params: ['kind', 'state'], body: { button: "the step's Sprout button", instructions: 'how this program does the step, for Sprout', expectedVersion: 'the version of the kind document the edit started from' }, auth: 'author', responses: { '200': 'saved or unchanged', '409': 'the document changed since; reload', '422': 'refused, with the reason' } });
  app.put('/kinds/:kind/sprout/:state', async (c) => {
    const { p, kind, ws } = await kindOf(c);
    const input = await body(c, StepSproutBody);
    const state = c.req.param('state');
    if (!kind.definition.states.some((x) => x.id === state)) throw notFound('state');
    if (!kind.document_id) throw new HttpError(422, `${kind.name} ships with the hub; a kind of your own, built on it, sets Sprout's work at its steps`);
    const doc = await documentById(ctx.db, kind.document_id);
    const head = doc ? await headVersion(ctx.db, doc) : undefined;
    if (!doc || !head) throw notFound('document');
    const yaml = withStepSprout(head.yaml, state, input);
    const r = await saveDocument(ctx, { orgId: p.orgId, workspaceId: ws.id, documentId: doc.id, yaml, message: STEP_SPROUT_MESSAGE, expectedVersionId: input.expectedVersion, authorUserId: p.userId, writer: p, who: who(p), surface: p.surface });
    ctx.log.info('flow.step_sprout.saved', { prefix: kind.address, documentId: doc.id, state, status: r.status, button: !!input.button?.trim(), instructions: input.instructions?.trim().length ?? 0, by: p.userId });
    if (r.status === 'conflict') return c.json({ error: `${kind.address} changed while you edited it; reload to start from what it is now.` }, 409);
    return c.json({ status: r.status, version: r.version.id });
  });

  reg.add({ method: 'put', path: '/kinds/:kind/proof', summary: "Set what proof does to a kind's items (VAN-3170): moves lets commits, releases, and deployments move them from now on, and shows links those beside them while people move them. Saved into the kind's document as a new version; on a list the hub ships, kept on the list. Nothing is moved for what landed before", tag: 'documents', params: ['kind'], body: { proof: 'moves or shows', expectedVersion: 'the version of the kind document the change started from; none for a list the hub ships' }, auth: 'author', responses: { '200': 'saved or unchanged', '403': 'only the leads of the space', '409': 'the document changed since; reload', '422': 'refused, with the reason' } });
  app.put('/kinds/:kind/proof', async (c) => {
    const { p, kind, ws } = await kindOf(c);
    const input = await body(c, ProofBody);
    await requireLead(ctx.db, p, ws, 'kinds');
    if (!kind.document_id) {
      const changed = await ctx.db.transaction(async (tx) => {
        const did = await chooseProof(tx, kind, input.proof, actorOf(p));
        if (did) await audit(tx, ctx.log, { orgId: p.orgId, who: p.userId, what: 'kind.proof', surface: p.surface, target: `kind:${kind.address}`, details: { proof: input.proof } });
        return did;
      });
      return c.json({ status: changed ? 'saved' : 'unchanged' });
    }
    const doc = await documentById(ctx.db, kind.document_id);
    const head = doc ? await headVersion(ctx.db, doc) : undefined;
    if (!doc || !head) throw notFound('document');
    if (!input.expectedVersion) throw new HttpError(422, 'name expectedVersion, the version of the kind document the change started from');
    const r = await saveDocument(ctx, { orgId: p.orgId, workspaceId: ws.id, documentId: doc.id, yaml: withProofAct(head.yaml, input.proof), message: PROOF_MESSAGE[input.proof], expectedVersionId: input.expectedVersion, authorUserId: p.userId, writer: p, who: who(p), surface: p.surface });
    ctx.log.info('flow.proof.saved', { prefix: kind.address, documentId: doc.id, proof: input.proof, status: r.status, by: p.userId });
    if (r.status === 'conflict') return c.json({ error: `${kind.address} changed while you edited it; reload to start from what it is now.` }, 409);
    return c.json({ status: r.status, version: r.version.id });
  });

  reg.add({ method: 'post', path: '/kinds/:kind/flow/actions', summary: "Make an Orrery action start on one of the kind's moves (VAN-3064): an on entry written into the action in Orrery, for the event vantage.item.moved with the kind, from, and to; the action is handed the item's key and the move's event id, and runs once per event", tag: 'documents', params: ['kind'], body: { from: 'the state the move leaves', to: 'the state it enters', action: "the Orrery action's id" }, auth: 'author', responses: { '200': 'attached, or it already starts there', '409': 'the hub reads no catalog', '422': 'the kind draws no such move' } });
  app.post('/kinds/:kind/flow/actions', async (c) => {
    const { p, kind } = await kindOf(c);
    const input = await body(c, z.object({ from: z.string().min(1).max(60), to: z.string().min(1).max(60), action: z.string().min(1).max(200) }).strict());
    if (!kind.definition.moves.some((m) => m.from === input.from && m.to === input.to)) throw new HttpError(422, `${kind.name} draws no move from ${input.from} to ${input.to}`);
    return c.json({ line: await attachMoveAction(ctx, p, kind.address, input, input.action) });
  });

  reg.add({ method: 'put', path: '/kinds/:kind/types/:type/action', summary: "Bind the Orrery action that fulfils a type of request (VAN-3163): accepting one starts a run of it, as the person who accepts. The binding is an on entry written into the action in Orrery, for the event vantage.request.accept with the kind and the type, and the hub keeps no copy; null takes it away", tag: 'documents', params: ['kind', 'type'], body: { action: "the Orrery action's id, or null for none" }, auth: 'viewer', responses: { '200': 'bound, in a line', '403': "only the type's owner and the leads of the space, or Orrery does not let the caller run the action", '409': 'the hub reads no catalog, or Orrery keeps the action in a file', '422': 'the type is not fulfilled by an action, or the action needs something no request carries' } });
  app.put('/kinds/:kind/types/:type/action', async (c) => {
    const p = principal(c);
    const kind = await kindNamed(ctx.db, p.orgId, c.req.param('kind').replace(':', '/'));
    if (!kind) throw notFound('kind');
    const ws = await requireWorkspaceById(ctx.db, p, kind.workspace_id, 'viewer');
    const input = await body(c, z.object({ action: z.string().min(1).max(200).nullable() }).strict());
    return c.json({ line: await bindType(ctx, p, ws, kind, c.req.param('type'), input.action) });
  });

  reg.add({ method: 'post', path: '/workspaces/:workspace/kinds', summary: 'A new kind of work, saved as a document of its own: from a template (expedited or gated), or built on another kind you can read, which it follows until its flow is changed. No call copies a kind (VAN-3179 point 3)', tag: 'documents', params: ['workspace'], body: { name: 'the kind as people say it', template: 'expedited or gated', approvers: 'for gated: who approves, by email or team:<slug>', base: 'in place of a template: the address of the kind it builds on (space/kind)' }, auth: 'author', responses: { '201': 'made', '400': 'refused, with the reason' } });
  app.post('/workspaces/:workspace/kinds', async (c) => {
    const p = principal(c);
    const ws = await requireWorkspace(ctx.db, p, c.req.param('workspace'), 'author');
    const input = await body(c, NewBody);
    const from = 'base' in input ? `built on ${input.base}` : `from the ${input.template} template`;
    const r = await saveDocument(ctx, { orgId: p.orgId, workspaceId: ws.id, name: input.name, yaml: newKindYaml(input), message: `a new kind of work ${from}`, authorUserId: p.userId, writer: p, who: who(p), surface: p.surface });
    ctx.log.info('flow.kind-made', { kind: `${ws.slug}/${r.document.slug}`, ...('base' in input ? { base: input.base } : { template: input.template }), workspaceId: ws.id, status: r.status, by: p.userId });
    if (r.status === 'conflict') return c.json({ error: 'a document by that name changed while you made it' }, 409);
    return c.json({ kind: `${ws.slug}/${r.document.slug}`, document: r.document.slug }, 201);
  });

  return app;
}

/** The kind's document with a new path or lifecycle laid in. A kind whose proof shows goes on showing: only its owner's setting turns moving on (VAN-3170). */
function laid(kind: KindRow, base: KindDef | undefined, yaml: string, input: FlowSpec | { readonly lifecycle: LifecycleEdit }): string {
  const next = 'lifecycle' in input ? withLifecycle(yaml, input.lifecycle, base) : withFlow(yaml, input, base);
  return showsProof(kind.definition) ? withProofAct(next, 'shows') : next;
}

/** What saving this change would touch, read as the save reads it: the kind's document with the change laid in, over its base; or why the kind cannot take it, in the save's own words. Undefined for a kind the hub ships, which no save changes. */
async function flowImpact(ctx: AppContext, kind: KindRow, base: KindDef | undefined, lay: (yaml: string) => string): Promise<{ readonly impact?: KindImpact; readonly refused?: string } | undefined> {
  const doc = kind.document_id ? await documentById(ctx.db, kind.document_id) : undefined;
  const head = doc ? await headVersion(ctx.db, doc) : undefined;
  if (!head) return undefined;
  try {
    const parsed = parseDocumentText(lay(head.yaml), 'kind.vantage.yaml').document;
    const def = parsed ? kindOf(parsed, base) : undefined;
    return def ? { impact: await kindImpact(ctx.db, kind, def) } : undefined;
  } catch (err) {
    ctx.log.debug('flow.impact.unread', { prefix: kind.address, error: err as Error });
    return { refused: err instanceof Error ? err.message : String(err) };
  }
}

/** Whether a workspace's settings let a person approve their own submission: yes unless they say `approvals.self_approve: false` (VAN-2031). */
export function selfOf(settings: unknown): boolean {
  const a = (settings as { approvals?: { self_approve?: unknown } } | null)?.approvals;
  return a?.self_approve !== false;
}
