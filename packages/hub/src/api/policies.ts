/**
 * Ruling policies and governance over HTTP (VAN-2016, VAN-2017). The text
 * verbs, the workspace's Authority settings, Preferences, and the
 * admin pages call the same services: `changePolicies` writes, `governance`
 * and `access` read.
 */
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context.ts';
import type { HubEnv } from '../web/env.ts';
import type { OpenApiRegistry } from './openapi.ts';
import { body, principal } from './common.ts';
import { badRequest } from '../http.ts';
import { requireRoom } from '../roles.ts';
import { changeLayer, changePolicies, parsePoliciesText, policiesDoc, policiesThing, type PoliciesDoc } from '../decisions/policy-text.ts';
import { PolicySchema, WORK_RULES, type Policy } from '../decisions/policy-schema.ts';
import { governance } from '../governance/model.ts';
import { access, reachOf } from '../governance/access.ts';
import { writerName } from '../decisions/owner.ts';

const TextBody = z.object({ text: z.string().max(200_000), dryRun: z.boolean().optional() }).strict();

/** A layer named as people name it: estate, kind:<kind>, scope:<id>, workspace:<slug>. */
const LayerName = z
  .string()
  .regex(/^(estate|(kind|scope|workspace):\S+)$/, 'a layer is estate, kind:<kind>, scope:<id>, or workspace:<slug>');

const LayerBody = z.object({ layer: LayerName, policy: PolicySchema.nullable(), dryRun: z.boolean().optional() }).strict();

/** What a page's form sends: each field as text, an empty one inherited from the layer above. */
const FormBody = z
  .object({
    layer: LayerName,
    rulers: z.string().max(4_000).optional(),
    needs: z.number().int().nullable().optional(),
    separate: z.enum(['', 'yes', 'no']).optional(),
    agents: z.enum(['', 'yes', 'no']).optional(),
    escalate_days: z.number().int().nullable().optional(),
    lines_rulers: z.string().max(4_000).optional(),
    lines_needs: z.number().int().nullable().optional(),
    work: z.enum(['', ...WORK_RULES]).optional(),
    locked: z.boolean().optional(),
    dryRun: z.boolean().optional(),
  })
  .strict();

const DeputyBody = z.object({ deputy: z.string().trim().min(1).max(200), until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).strict();

const list = (raw: string | undefined): string[] | undefined => {
  const out = (raw ?? '').split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);
  return out.length ? out : undefined;
};
const yes = (raw: string | undefined): boolean | undefined => (raw === 'yes' ? true : raw === 'no' ? false : undefined);

/** A form's fields as a policy: only what it sets. */
export function formPolicy(f: z.output<typeof FormBody>): Policy | null {
  const lines = { ...(list(f.lines_rulers) ? { rulers: list(f.lines_rulers)! } : {}), ...(f.lines_needs ? { needs: f.lines_needs } : {}) };
  const raw = {
    ...(list(f.rulers) ? { rulers: list(f.rulers)! } : {}),
    ...(f.needs ? { needs: f.needs } : {}),
    ...(yes(f.separate) !== undefined ? { separate: yes(f.separate)! } : {}),
    ...(yes(f.agents) !== undefined ? { agents: yes(f.agents)! } : {}),
    ...(f.escalate_days ? { escalate_days: f.escalate_days } : {}),
    ...(Object.keys(lines).length ? { lines } : {}),
    ...(f.work ? { work: f.work } : {}),
    ...(f.locked ? { locked: true } : {}),
  };
  const parsed = PolicySchema.safeParse(raw);
  if (!parsed.success) throw badRequest(parsed.error.issues.map((i) => `${i.path.join('.') || 'policy'}: ${i.message}`).join('; '));
  return Object.keys(parsed.data).length ? parsed.data : null;
}

const at = (layer: string): Parameters<typeof changeLayer>[2] => {
  if (layer === 'estate') return { kind: 'estate' };
  const [kind, ...rest] = layer.split(':');
  return { kind: kind as 'kind' | 'scope' | 'workspace', name: rest.join(':') };
};

export function policyRoutes(ctx: AppContext, reg: OpenApiRegistry): Hono<HubEnv> {
  const app = new Hono<HubEnv>();

  reg.add({ method: 'get', path: '/policies', summary: 'Who rules records in each layer of the tree, and the deputies in force, as text and as fields (VAN-2016)', tag: 'decisions' });
  app.get('/policies', async (c) => {
    const p = principal(c);
    const thing = await policiesThing(ctx, p);
    return c.json({ ...thing, policies: await policiesDoc(ctx.db, p.orgId) });
  });

  reg.add({ method: 'put', path: '/policies', summary: 'Replace the ruling policies with this text; dryRun answers who gains and loses the right to rule and saves nothing', tag: 'decisions', body: { text: 'YAML', dryRun: 'boolean' } });
  app.put('/policies', async (c) => {
    const b = await body(c, TextBody);
    return c.json(await changePolicies(ctx, principal(c), parsePoliciesText(b.text), principal(c).surface, b.dryRun));
  });

  reg.add({ method: 'put', path: '/policies/layer', summary: "Set one layer's policy, or clear it with policy: null", tag: 'decisions', body: { layer: 'estate | kind:<kind> | scope:<id> | workspace:<slug>', policy: 'fields', dryRun: 'boolean' } });
  app.put('/policies/layer', async (c) => {
    const b = await body(c, LayerBody);
    return c.json(await changeLayer(ctx, principal(c), at(b.layer), b.policy, principal(c).surface, b.dryRun));
  });

  reg.add({ method: 'post', path: '/policies/form', summary: "Set one layer's policy from a page's form: each field as text, an empty one inherited", tag: 'decisions' });
  app.post('/policies/form', async (c) => {
    const b = await body(c, FormBody);
    return c.json(await changeLayer(ctx, principal(c), at(b.layer), formPolicy(b), principal(c).surface, b.dryRun));
  });

  reg.add({ method: 'put', path: '/deputies', summary: 'Name a deputy who rules in your place until a date', tag: 'decisions', body: { deputy: 'an address', until: 'YYYY-MM-DD' } });
  app.put('/deputies', async (c) => {
    const p = principal(c);
    const b = await body(c, DeputyBody);
    const me = (await writerName(ctx.db, p.userId)) ?? p.userId;
    const doc = await policiesDoc(ctx.db, p.orgId);
    const next: PoliciesDoc = { ...doc, deputies: [...(doc.deputies ?? []).filter((d) => !(d.for === me && d.deputy === b.deputy.toLowerCase())), { for: me, deputy: b.deputy, until: b.until }] };
    return c.json(await changePolicies(ctx, p, next, p.surface));
  });

  reg.add({ method: 'delete', path: '/deputies/:deputy', summary: 'End a deputy of yours now', tag: 'decisions' });
  app.delete('/deputies/:deputy', async (c) => {
    const p = principal(c);
    const me = (await writerName(ctx.db, p.userId)) ?? p.userId;
    const doc = await policiesDoc(ctx.db, p.orgId);
    const gone = c.req.param('deputy').toLowerCase();
    return c.json(await changePolicies(ctx, p, { ...doc, deputies: (doc.deputies ?? []).filter((d) => !(d.for === me && d.deputy === gone)) }, p.surface));
  });

  reg.add({ method: 'get', path: '/governance', summary: 'Every layer and its policy, who rules each space, proposals waiting, policy changes, and findings (VAN-2017); admins only', tag: 'admin' });
  app.get('/governance', async (c) => {
    const p = requireRoom(principal(c), 'organization', 'read');
    return c.json(await governance(ctx.dbRead, p.orgId));
  });

  reg.add({ method: 'get', path: '/governance/access', summary: "People, teams, grants, tokens, delegations, and deputies; with person, that person's whole reach (VAN-2017); admins only", tag: 'admin', query: ['person'] });
  app.get('/governance/access', async (c) => {
    const p = requireRoom(principal(c), 'organization', 'read');
    const a = await access(ctx.dbRead, p.orgId);
    const person = c.req.query('person');
    return c.json(person ? { reach: (await reachOf(ctx.dbRead, p.orgId, a, person)) ?? null } : a);
  });

  return app;
}
