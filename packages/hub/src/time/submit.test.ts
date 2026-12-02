/** A person submits a week to the organization's endpoint in Vantage's own schema, and sees each answer on the timesheet (VAN-3096). */
import { beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { testApp, type TestApp } from '../testing.ts';
import { agent, type Agent } from '../mcp/testing.ts';
import type { Principal } from '../auth/principal.ts';
import { hmacVerify, sha256 } from '../crypto.ts';
import { putSecret } from '../secrets.ts';
import { put } from '../tracking/write.ts';
import { weekOf } from './sheet.ts';
import { timesheetThing } from './text.ts';

const TREE = `source: hub
scopes:
  - { id: acme, name: Acme, kind: organization }
  - { id: storefront, name: Storefront, kind: program, parent: acme }
workspaces:
  shop: { owner: acme, program: storefront }
`;

const LINES = `charge-lines:
  storefront:
    - { id: build, project: Storefront rebuild, task: Build, code: '4000', project-id: P-100, service-item: Engineering }
`;

const WORK = 'title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n';
const MONDAY = '2026-11-16';
const SUNDAY = weekOf(MONDAY);
const ENDPOINT = 'https://time.example.com/vantage';

/** The submission schema as published; version 1 never changes once released. */
const SCHEMA_V1 = JSON.parse(readFileSync(join(import.meta.dir, 'time-submission-v1.json'), 'utf8')) as Schema;

interface Schema {
  readonly type?: string;
  readonly const?: unknown;
  readonly required?: readonly string[];
  readonly properties?: Readonly<Record<string, Schema>>;
  readonly additionalProperties?: boolean | Schema;
  readonly items?: Schema;
  readonly propertyNames?: { readonly pattern: string };
}

/** The problems a value has against the parts of JSON Schema the submission schema uses. */
function problems(v: unknown, s: Schema, at = '$'): string[] {
  if (s.const !== undefined) return v === s.const ? [] : [`${at} is not ${String(s.const)}`];
  if (s.type === 'string') return typeof v === 'string' ? [] : [`${at} is not a string`];
  if (s.type === 'number') return typeof v === 'number' ? [] : [`${at} is not a number`];
  if (s.type === 'array') return Array.isArray(v) ? v.flatMap((x, i) => problems(x, s.items ?? {}, `${at}[${i}]`)) : [`${at} is not an array`];
  if (s.type === 'object') {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return [`${at} is not an object`];
    const o = v as Record<string, unknown>;
    const out = (s.required ?? []).filter((k) => !(k in o)).map((k) => `${at}.${k} is missing`);
    for (const [k, x] of Object.entries(o)) {
      if (s.propertyNames && !new RegExp(s.propertyNames.pattern).test(k)) out.push(`${at}.${k} is not a name it takes`);
      const own = s.properties?.[k];
      if (own) out.push(...problems(x, own, `${at}.${k}`));
      else if (s.additionalProperties === false) out.push(`${at}.${k} is not in the schema`);
      else if (s.additionalProperties && typeof s.additionalProperties === 'object') out.push(...problems(x, s.additionalProperties, `${at}.${k}`));
    }
    return out;
  }
  return [];
}

describe('submitting a week', () => {
  let t: TestApp;
  let ada: { principal: Principal; headers: Record<string, string> };
  let adaAgent: Agent;
  let admin: Agent;
  const sent: { headers: Headers; body: string }[] = [];
  let answer: { status: number; json: unknown } = { status: 200, json: { status: 'accepted', ref: 'TS-881' } };
  beforeAll(async () => {
    const fetchImpl = Object.assign(
      async (_input: string | URL | Request, init?: RequestInit) => {
        sent.push({ headers: new Headers(init?.headers), body: String(init?.body) });
        return new Response(JSON.stringify(answer.json), { status: answer.status, headers: { 'content-type': 'application/json' } });
      },
      { preconnect: () => undefined },
    );
    t = await testApp({ fetch: fetchImpl });
    const root = await t.bearer('root', { admin: true });
    admin = await agent(t, root.headers);
    ada = await t.bearer('ada');
    adaAgent = await agent(t, ada.headers);
    await adaAgent.call('vantage_tool', { tool: 'vantage_workspaces', arguments: { action: 'create', name: 'Shop' } });
    await adaAgent.call('vantage_write', { writes: [{ address: 'shop/work', text: WORK }] });
    await admin.call('vantage_write', { writes: [{ address: 'scopes', text: TREE }, { address: 'time', text: LINES }] });
    await put(t.ctx, ada.principal, { kind: 'SW', title: 'Rebuild the cart', owner: 'me' }, undefined);
    const week = `person: ada@example.com\nweek: ${SUNDAY}\nentries:\n  - { day: ${MONDAY}, item: SW-1, hours: 8, note: cart totals }\n`;
    await adaAgent.call('vantage_write', { writes: [{ address: `timesheet/${MONDAY}`, text: week }] });
  });

  const submit = async (): Promise<{ text: string; isError: boolean }> => {
    const now = (await timesheetThing(t.ctx, ada.principal, MONDAY, undefined)).text;
    return adaAgent.attempt('vantage_write', { writes: [{ address: `timesheet/${MONDAY}`, text: now.replace(/^status: \w+$/m, 'status: submitted') }] });
  };

  test('until an admin turns submission on and sets the endpoint, nothing is sent', async () => {
    const r = await submit();
    expect(r.text).toContain('submission is off');
    expect(sent).toHaveLength(0);
    expect((await timesheetThing(t.ctx, ada.principal, MONDAY, undefined)).text).toContain('status: open');
  });

  test('a submission posts the week in the published schema, signed, and the answer shows', async () => {
    await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, ada.principal.orgId, 'time-endpoint', 'shared-secret');
    expect(await admin.call('vantage_patch', { edits: [{ address: 'time', old: 'submit:\n  on: false', new: `submit:\n  on: true\n  endpoint: ${ENDPOINT}\n  secret: time-endpoint` }] })).toContain('saved time');
    expect((await submit()).text).toContain('the time system accepted it');
    expect(sent).toHaveLength(1);
    const body = JSON.parse(sent[0]!.body) as { rows: { hours: Record<string, number>; project: string; notes?: string[] }[]; person: { email: string }; callback: { url: string; token: string }; id: string };
    expect(problems(body, SCHEMA_V1)).toEqual([]);
    expect(body.person.email).toBe('ada@example.com');
    expect(body.rows).toEqual([expect.objectContaining({ project: 'Storefront rebuild', task: 'Build', code: '4000', project_id: 'P-100', service_item: 'Engineering', hours: { [MONDAY]: 8 }, total: 8, notes: [`${MONDAY} SW-1: cart totals`] })]);
    expect(sent[0]!.headers.get('x-vantage-schema')).toBe('time-submission/1');
    // What was sent is kept, but the callback token only as its hash.
    expect((await t.ctx.db.query<{ body: string }>('select body::text as body from time_submissions'))[0]!.body).not.toContain(body.callback.token);
    expect(await hmacVerify('shared-secret', sent[0]!.body, sent[0]!.headers.get('x-vantage-signature')!.replace('sha256=', ''))).toBe(true);
    const text = (await timesheetThing(t.ctx, ada.principal, MONDAY, undefined)).text;
    expect(text).toContain('status: accepted');
    expect(text).toContain('ref: TS-881');
    // An accepted week takes no more time.
    const changed = text.replace('hours: 8', 'hours: 6');
    expect((await adaAgent.attempt('vantage_write', { writes: [{ address: `timesheet/${MONDAY}`, text: changed }] })).text).toContain('is accepted');
  });

  test('the time system approves later, and rejects later with a reason, through the callback', async () => {
    const body = JSON.parse(sent[0]!.body) as { callback: { url: string; token: string } };
    const path = new URL(body.callback.url).pathname;
    const wrong = await t.json(path, { method: 'POST', headers: { authorization: 'Bearer nope' }, body: JSON.stringify({ status: 'approved' }) });
    expect(wrong.status).toBe(404);
    const ok = await t.json(path, { method: 'POST', headers: { authorization: `Bearer ${body.callback.token}` }, body: JSON.stringify({ status: 'approved' }) });
    expect(ok.status).toBe(200);
    expect((await timesheetThing(t.ctx, ada.principal, MONDAY, undefined)).submission?.status).toBe('approved');
    const bare = await t.json(path, { method: 'POST', headers: { authorization: `Bearer ${body.callback.token}` }, body: JSON.stringify({ status: 'rejected' }) });
    expect(bare.status).toBe(400);
    await t.json(path, { method: 'POST', headers: { authorization: `Bearer ${body.callback.token}` }, body: JSON.stringify({ status: 'rejected', reason: 'Monday is a holiday' }) });
    const s = (await timesheetThing(t.ctx, ada.principal, MONDAY, undefined)).submission!;
    expect([s.status, s.reason]).toEqual(['rejected', 'Monday is a holiday']);
    expect(s.history.map((h) => h.status)).toEqual(['submitted', 'accepted', 'approved', 'rejected']);
  });

  test('a rejected week changes again, and a submission the endpoint rejects shows its reason', async () => {
    const now = (await timesheetThing(t.ctx, ada.principal, MONDAY, undefined)).text;
    expect(await adaAgent.call('vantage_write', { writes: [{ address: `timesheet/${MONDAY}`, text: now.replace('hours: 8', 'hours: 6') }] })).toContain('6 h on SW-1');
    answer = { status: 200, json: { status: 'rejected', reason: 'over the period cap' } };
    expect((await submit()).text).toContain('rejected it: over the period cap');
    expect(sent).toHaveLength(2);
    answer = { status: 503, json: {} };
    const down = await submit();
    expect(down.text).toContain('the endpoint answered 503; nothing changed');
    expect((await timesheetThing(t.ctx, ada.principal, MONDAY, undefined)).submission?.reason).toBe('over the period cap');
  });

  test('version 1 of the schema is published and never changes', async () => {
    const r = await t.json('/api/v1/time/schema/1', { headers: ada.headers });
    expect(r.body).toEqual(SCHEMA_V1 as unknown as Record<string, unknown>);
    // A change to what version 1 says is a version 2 beside it; this pins version 1.
    expect((await sha256(JSON.stringify(SCHEMA_V1))).slice(0, 16)).toBe('774ccf23595bf9bb');
  });
});
