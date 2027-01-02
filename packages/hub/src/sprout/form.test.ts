/** An Orrery action's form in a chat (VAN-5109): Sprout fills it in and adds to it, only its person moves it, what came of it stands, and Orrery is never asked for a run. */
import { afterEach, describe, expect, test } from 'bun:test';
import { personPrincipal } from '../models/desk.ts';
import { putSecret } from '../secrets.ts';
import { fakeFetch } from '../testing.ts';
import { SPROUT_API, type ConversationEvent, type ConversationSummary } from './contract.ts';
import { openForm } from './form.ts';
import type { FormMove } from './form-shape.ts';
import { untoldForms } from './form-told.ts';
import { formDoor } from './form-tool.ts';
import { ANA, BEN, CODER, hostBench } from './hosted-bench.ts';

let bench: Awaited<ReturnType<typeof hostBench>> | undefined;
afterEach(async () => {
  await bench?.close();
  bench = undefined;
});

const WEB = 'https://orrery.example.com';
const HIRE = {
  id: 'hire',
  title: 'New employee',
  canRun: true,
  inputs: {
    first: { type: 'string', title: 'First name', required: true },
    store: { type: 'enum', title: 'Store', values: ['Harbor Street', 'North Gate'], required: true },
    manager: { type: 'person', title: 'Manager', required: true },
    account: { type: 'string', title: 'Account name' },
    by: { type: 'string', value: '{{ inputs.first }}' },
  },
};
const CATALOG = [
  { match: '/v1/actions/hire?', json: HIRE },
  { match: '/v1/actions/close?', json: { id: 'close', title: 'Close an account', canRun: false, inputs: {} } },
  { match: '/v1/actions/nightly?', json: { id: 'nightly', title: 'Nightly count', form: false, inputs: {} } },
  { match: '/v1/actions?', json: { actions: [{ id: 'hire', title: 'New employee' }] } },
  { match: '/v1/actions/', status: 404, json: { error: 'not found' } },
];

async function chat(env: Readonly<Record<string, string>> = { CATALOG_ASK: JSON.stringify({ url: 'https://catalog.example.com', token: 'catalog-ask', web: WEB }) }) {
  const net = fakeFetch(CATALOG);
  const h = (bench = await hostBench({ shared: true, env, fetch: net.fetch }));
  const { ctx } = h.t;
  await putSecret(ctx.db, ctx.config.SECRETS_KEY, h.orgId, 'catalog-ask', 'ask-123');
  const p = (await personPrincipal(ctx.db, h.key(BEN).userId))!;
  const up = await h.call(h.runtime!, '/api/v1/shared-host/frames', 'POST', { lines: [JSON.stringify({ hello: 1, agent: 'claude-code', person: '', can: ['files'] })] });
  expect(up.status).toBe(200);
  const c = (await h.call(BEN, SPROUT_API, 'POST', { template: CODER })).body as unknown as ConversationSummary;
  const move = (form: string, m: FormMove, as = BEN) => h.call(as, `${SPROUT_API}/${c.id}/send`, 'POST', { type: 'form', form, move: m });
  const read = (form: string, as = BEN) => h.call(as, `${SPROUT_API}/${c.id}/forms/${form}`);
  const kinds = async () => (await h.events(c.id)).flatMap((e: ConversationEvent) => (e.kind === 'form' || e.kind === 'form.moved' ? [e.kind] : []));
  return { h, ctx, p, c, move, read, kinds, calls: () => net.calls };
}
const holds = (inputs: Record<string, unknown>, missing: string[] = []): FormMove => ({ kind: 'holds', holds: { entity: null, inputs, missing, wrong: [] } });
const RUN: FormMove = { kind: 'run', run: 'run_1', state: 'pending', word: 'Waiting for approval', over: false, on: null };

describe("an Orrery action's form in a chat", () => {
  test('opens with what the person said by any name of an input, adds to the one that is open, keeps what they typed, and asks Orrery for no run', async () => {
    const s = await chat();
    const a = await openForm(s.ctx, s.p, s.c.id, { action: 'new employee', about: 'Jane Doe', inputs: { 'first name': 'Jane', store: 'harbor street' } });
    expect(a.card).toEqual({ action: 'hire', title: 'New employee', about: 'Jane Doe', web: WEB, added: { inputs: { first: 'Jane', store: 'Harbor Street' } } });
    expect(a.left).toEqual(['manager (Manager): a person in Orrery, by its key', 'account (Account name): string, optional']);
    expect((await s.move(a.form, holds({ first: 'Janet', store: 'Harbor Street', account: 'jdoe' }, ['Manager']))).status).toBe(200);
    const b = await openForm(s.ctx, s.p, s.c.id, { action: 'hire', inputs: { manager: 'sam' } });
    expect([b.form, b.card.about, b.left]).toEqual([a.form, 'Jane Doe', []]);
    expect((await s.read(a.form)).body).toEqual({ fill: { entity: null, inputs: { first: 'Janet', store: 'Harbor Street', account: 'jdoe', manager: 'sam' } } });
    expect(await s.kinds()).toEqual(['form', 'form']);
    expect(s.calls().map((c) => c.method)).not.toContain('POST');
    expect(s.calls().every((c) => c.url.includes('for=ben%40example.com'))).toBe(true);
  });

  test('refuses an answer the form does not take, an action its person may not run or has no form for, and names what they may run', async () => {
    const s = await chat();
    const open = (action: string, inputs = {}) => openForm(s.ctx, s.p, s.c.id, { action, inputs });
    await expect(open('hire', { store: 'Moon' })).rejects.toThrow('Harbor Street, North Gate');
    await expect(open('hire', { shoe: 9 })).rejects.toThrow('asks nothing named shoe');
    // An input the action works out is nobody's to fill in.
    await expect(open('hire', { by: 'x' })).rejects.toThrow('asks nothing named by');
    await expect(open('close')).rejects.toThrow('may not run');
    await expect(open('nightly')).rejects.toThrow('has no form');
    await expect(open('fire everyone')).rejects.toThrow('hire (New employee)');
    expect(await s.kinds()).toEqual([]);
  });

  test('only its person moves it, signed in; what it holds and what came of it reach Sprout once; once sent it is done, and the next ask opens a new one', async () => {
    const s = await chat();
    const a = await openForm(s.ctx, s.p, s.c.id, { action: 'hire', inputs: { first: 'Jane' } });
    expect(await untoldForms(s.ctx.db, s.c.id)).toBeUndefined();
    expect((await s.move(a.form, RUN, ANA)).status).toBeGreaterThanOrEqual(400);
    // An agent, which may hold a token, never says what its person did.
    expect((await s.h.call(s.h.runtime!, `${SPROUT_API}/${s.c.id}/send`, 'POST', { type: 'form', form: a.form, move: RUN })).status).toBeGreaterThanOrEqual(400);
    expect((await s.read(a.form, ANA)).status).toBeGreaterThanOrEqual(400);
    await s.move(a.form, holds({ first: 'Jane' }, ['Store', 'Manager']));
    expect(await untoldForms(s.ctx.db, s.c.id)).toContain('Still needed: Store, Manager.');
    // The same again is no news.
    await s.move(a.form, holds({ first: 'Jane' }, ['Store', 'Manager']));
    expect(await untoldForms(s.ctx.db, s.c.id)).toBeUndefined();

    expect((await s.move(a.form, RUN)).status).toBe(200);
    await s.move(a.form, RUN);
    await s.move(a.form, { ...RUN, state: 'succeeded', word: 'Done', over: true });
    expect(await s.kinds()).toEqual(['form', 'form.moved', 'form.moved']);
    const told = await untoldForms(s.ctx.db, s.c.id);
    expect(told).toContain('run run_1');
    expect(told).toContain('Done');
    expect((await s.move(a.form, { kind: 'discarded' })).status).toBe(409);
    expect((await s.move(a.form, { ...RUN, run: 'run_2' })).status).toBe(409);
    await s.move(a.form, holds({ first: 'Late' }));
    expect((await s.read(a.form)).body).toMatchObject({ fill: { inputs: { first: 'Jane' } }, stand: { run: 'run_1', over: true } });
    expect((await openForm(s.ctx, s.p, s.c.id, { action: 'hire' })).form).not.toBe(a.form);
    expect((await s.move(a.form, { kind: 'scheduled', title: 'x', href: 'javascript:alert(1)' })).status).toBe(400);
  });

  test("Sprout holds the tool, and a page may frame Orrery's, only where the hub names Orrery's pages", async () => {
    const s = await chat();
    const said = await formDoor(s.ctx, s.p, s.c.id)!({ action: 'hire', inputs: { first: 'Jane' } });
    expect(said).toContain('- store (Store): one of Harbor Street, North Gate');
    const frames = (r: Response) => /frame-src ([^;]*)/.exec(r.headers.get('content-security-policy') ?? '')?.[1];
    const page = () => s.h.t.app.request('/', { headers: { ...BEN, accept: 'text/html' } });
    expect(frames(await page())).toContain(WEB);
    await bench!.close();
    const bare = await chat({});
    expect(formDoor(bare.ctx, bare.p, bare.c.id)).toBeUndefined();
  });
});
