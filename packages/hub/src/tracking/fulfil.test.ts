/** A request type an action fulfils (VAN-3163 point 6): the action is bound in the catalog, an accept starts it once, and its end is the request's. */
import { describe, expect, test } from 'bun:test';
import { personCheck, world } from '../testing.ts';
import { putSecret } from '../secrets.ts';
import { readRun, runCause } from '../catalog/runs.ts';
import { PAGE_HEADER } from '../web/app-paths.ts';
import { findItem } from './access.ts';
import { answerQuestion } from './questions.ts';
import { link, move, put } from './write.ts';

const ASK = { url: 'https://catalog.example.com', token: 'catalog-ask', web: 'https://orrery.example.com' };
const DESK = `title: IT desk
kind:
  prefix: DESK
  name: IT desk
  base: request
  labels:
    - { name: system, type: text, title: System }
  types:
    - { name: access-reset, title: Access reset, nature: problem, asks: [system], owner: ada@example.com, fulfilled_by: action, hint: You are locked out of a system. }
    - { name: till-key, title: A key to the till, nature: problem, asks: [system], owner: ada@example.com, fulfilled_by: action, approvers: [cy@example.com] }
    - { name: question, title: Question, nature: question }
views: []
`;

interface Run {
  readonly id: string;
  readonly event: string;
  readonly inputs: Record<string, unknown>;
  readonly for: string;
  readonly work: string[];
  state: string;
  summary: string | null;
}

/** A catalog that keeps each action's bindings, starts one run for each event, and says how each ended. */
function catalog() {
  const on: Record<string, { event: string; where?: Record<string, string>; as: string }[]> = { reset: [], notify: [], restart: [] };
  const titles: Record<string, string> = { reset: 'Reset access', notify: 'Tell the desk', restart: 'Restart a service' };
  const runs: Run[] = [];
  const net = { lost: false };
  const answer = (method: string, path: string, body: unknown): [number, unknown] => {
    const [, id = '', part] = /^\/v1\/actions\/([a-z]+)(?:\/([a-z]+))?/.exec(path) ?? [];
    if (path.startsWith('/v1/actions?on=')) return [200, { actions: Object.keys(on).filter((a) => on[a]!.length).map((a) => ({ id: a, title: titles[a], on: on[a] })) }];
    if (path.startsWith('/v1/actions?for=')) return [200, { actions: Object.keys(on).map((a) => ({ id: a, title: titles[a] })) }];
    if (part === 'on') {
      const entry = JSON.stringify(body);
      on[id] = [...on[id]!.filter((e) => JSON.stringify(e) !== entry), ...(method === 'POST' ? [body as (typeof on)[string][number]] : [])];
      return [200, { action: { id, title: titles[id] }, on: on[id], added: true }];
    }
    if (part === 'run') {
      const ask = body as Omit<Run, 'id' | 'state' | 'summary'>;
      const run = runs.find((r) => r.event === ask.event) ?? { ...ask, id: `r${runs.length + 1}`, state: 'running', summary: null };
      if (!runs.includes(run)) runs.push(run);
      return [201, { id: run.id, action: id, state: run.state }];
    }
    if (id) return [200, { id, title: titles[id], ...(id === 'restart' ? { blueprint: 'service' } : {}), inputs: { item: { type: 'string', required: true }, event: { type: 'string' }, system: { type: 'string', required: true } } }];
    const run = runs.find((r) => path.startsWith(`/v1/action-runs/${r.id}?`));
    return run ? [200, { id: run.id, action: 'reset', state: run.state, summary: run.summary, log: [] }] : [404, { error: 'no such run' }];
  };
  const fetch = Object.assign(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input instanceof Request ? input.url : input);
      const [status, json] = answer(init?.method ?? 'GET', url.slice(ASK.url.length), init?.body ? JSON.parse(String(init.body)) : undefined);
      if (net.lost && url.endsWith('/run')) throw new DOMException('timed out', 'TimeoutError');
      return new Response(JSON.stringify(json), { status, headers: { 'content-type': 'application/json' } });
    },
    { preconnect: () => undefined },
  );
  return { fetch, on, runs, net };
}

const desk = world(async (t) => {
  // ada runs the IT desk; bob only files there, and cy approves a key.
  const [ada, bob, cy] = [await t.bearer('ada'), await t.bearer('bob'), await t.bearer('cy')];
  await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, ada.principal.orgId, 'catalog-ask', 'ask-123');
  const ws = (await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Desk' }) })).body as { slug: string };
  const made = await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: DESK }) });
  expect(made.status).toBe(201);
  await personCheck(t.ctx.db, ws.slug);
  await put(t.ctx, bob.principal, { kind: 'DESK', title: 'Locked out of the till', labels: { type: 'access-reset', system: 'Till' } }, 'p1');
  return { ada, bob, cy, slug: ws.slug };
});

async function seeded(bound = true) {
  const net = catalog();
  const t = await desk({ env: { CATALOG_ASK: JSON.stringify(ASK) }, fetch: net.fetch });
  const { ada, bob, slug } = t.made;
  const kind = (await findItem(t.ctx, ada.principal, 'DESK-1')).kind.address;
  const entry = { event: 'vantage.request.accept', where: { kind, type: 'access-reset' }, as: 'ada@example.com' };
  if (bound) net.on['reset']!.push(entry);
  let n = 0;
  const accept = (more: object = {}) => move(t.ctx, ada.principal, 'DESK-1', { to: 'accepted', ...more }, `m${n++}`);
  /** Runs the reads the hub queued, as a worker runs them. */
  const read = async () => {
    const queued = await t.ctx.db.query<{ payload: { run: string; cause: string } }>("delete from jobs where kind = 'catalog-run' returning payload");
    for (const j of queued) await readRun(t.ctx, ada.principal.orgId, j.payload.run, runCause(j.payload.cause));
  };
  const ends = async (state: string, summary: string | null = null) => {
    await read();
    const run = net.runs.at(-1)!;
    Object.assign(run, { state, summary });
    await readRun(t.ctx, ada.principal.orgId, run.id, 'event');
  };
  const item = async () => (await findItem(t.ctx, ada.principal, 'DESK-1')).item;
  const page = async (who: { headers: Record<string, string> }, path: string) => (await t.app.request(`/w/${slug}/${path}`, { headers: { ...who.headers, [PAGE_HEADER]: '1' } })).text();
  const bind = (who: { headers: Record<string, string> }, action: string | null, type = 'access-reset') => t.json(`/api/v1/kinds/${kind.replace('/', ':')}/types/${type}/action`, { method: 'PUT', headers: who.headers, body: JSON.stringify({ action }) });
  return { t, ada, bob, slug, kind, entry, net, accept, read, ends, item, page, bind };
}

describe('a request an action fulfils', () => {
  test('its action is picked on the kind page and kept in the catalog alone; with none or two, an accept is refused and says where to set it', async () => {
    const w = await seeded(false);
    await expect(w.accept()).rejects.toThrow(/no action is bound to Access reset.*\/flow\/it-desk#fl-types/);
    expect((await w.bind(w.bob, 'reset')).status).toBe(403);
    // One that runs on a thing in the catalog could start for no request.
    expect((await w.bind(w.ada, 'restart')).status).toBe(422);
    expect((await w.bind(w.ada, 'reset', 'question')).status).toBe(422);
    expect((await w.bind(w.ada, 'notify')).status).toBe(200);
    expect((await w.bind(w.ada, 'reset')).body).toMatchObject({ line: 'Accepting a request of type Access reset now starts Reset access' });
    expect(w.net.on).toEqual({ reset: [w.entry], notify: [], restart: [] });
    const shown = JSON.parse(await w.page(w.ada, 'flow/it-desk')) as { view: { types: { types: unknown[] } } };
    expect(shown.view.types.types).toMatchObject([{ name: 'access-reset', edits: true, bound: [{ id: 'reset', title: 'Reset access', href: 'https://orrery.example.com/actions/reset' }] }, { name: 'till-key', bound: [] }]);
    w.net.on['notify']!.push(w.entry);
    await expect(w.accept()).rejects.toThrow(/2 actions are bound/);
    expect((await w.item()).state).toBe('new');
    expect(w.net.runs).toEqual([]);
  });

  test('an accept runs it once as the person who accepts, the run is its work, and a good end resolves it with a public line', async () => {
    const w = await seeded();
    // The gate's own refusals come first: no action starts for an accept that would not go through.
    await expect(move(w.t.ctx, w.bob.principal, 'DESK-1', { to: 'accepted' }, 'b1')).rejects.toThrow();
    expect(w.net.runs).toEqual([]);
    // The catalog starts the run and its answer is lost: the request stays, and the next accept gets that run.
    w.net.net.lost = true;
    await expect(w.accept()).rejects.toThrow(/Accept it again/);
    expect((await w.item()).state).toBe('new');
    w.net.net.lost = false;
    expect((await w.accept()).line).toContain('it started Reset access in Orrery');
    expect(w.net.runs).toHaveLength(1);
    expect(w.net.runs[0]).toMatchObject({ for: 'ada@example.com', work: ['DESK-1'], inputs: { item: 'DESK-1', system: 'Till', event: w.net.runs[0]!.event } });
    expect(await w.item()).toMatchObject({ state: 'accepted', links: [{ rel: 'proof', target: 'run:orrery#r1' }] });
    await w.read();
    expect((await w.accept()).line).toContain('already accepted');
    const team = await w.page(w.ada, 'work/DESK-1');
    expect(team).toContain('https://orrery.example.com/actions/runs/r1');
    expect(team).toContain('Under way');
    const list = await w.page(w.ada, 'work?kind=DESK');
    expect(list).not.toContain('blocked');
    const his = JSON.parse(await (await w.t.app.request('/api/v1/items/DESK-1', { headers: w.bob.headers })).text()) as { card: unknown };
    expect(his.card).toMatchObject({ stateText: 'Under way', became: [{ title: 'Reset access', state: 'Under way' }] });
    await w.ends('succeeded');
    expect((await w.item()).state).toBe('resolved');
    const after = await w.page(w.bob, 'work/DESK-1');
    expect(after).toContain('Done: Reset access.');
    expect(after).not.toContain('orrery.example.com');
  });

  test('a bad end leaves it open and asks its owner with the reason; starting it again is a new run, and its good end resolves the request', async () => {
    const w = await seeded();
    await w.accept();
    await w.ends('failed', 'The till refused the reset.');
    let s = await w.item();
    expect(s).toMatchObject({ state: 'accepted', questions: [{ header: 'Its action did not finish', to: [{ kind: 'user', id: w.ada.principal.userId }] }] });
    expect(s.questions[0]!.text).toContain('Reset access failed');
    expect(s.questions[0]!.text).toContain('The till refused the reset.');
    // Refused by the catalog, the answer is not kept and the question stays.
    w.net.on['reset'] = [];
    await expect(answerQuestion(w.t.ctx, w.ada.principal, 'DESK-1', { option: 'Start it again' }, 'a1')).rejects.toThrow(/no action is bound/);
    expect((await w.item()).questions).toHaveLength(1);
    w.net.on['reset'] = [w.entry];
    await answerQuestion(w.t.ctx, w.ada.principal, 'DESK-1', { option: 'Start it again' }, 'a2');
    s = await w.item();
    expect(s).toMatchObject({ state: 'accepted', questions: [], links: [{ rel: 'proof', target: 'run:orrery#r2' }] });
    // An accept sent again does what the answer does, and takes the question back.
    await w.ends('declined', 'Not today.');
    expect((await w.item()).questions).toHaveLength(1);
    await w.accept();
    expect(await w.item()).toMatchObject({ questions: [], links: [{ target: 'run:orrery#r3' }] });
    expect(new Set(w.net.runs.map((r) => r.event)).size).toBe(3);
    await w.ends('succeeded');
    expect((await w.item()).state).toBe('resolved');
  });

  test('a type with approvers starts nothing before their yes, and starts again only on the words they approved', async () => {
    const w = await seeded();
    const { cy } = w.t.made;
    w.net.on['reset']!.push({ ...w.entry, where: { kind: w.kind, type: 'till-key' } });
    await put(w.t.ctx, w.bob.principal, { kind: 'DESK', title: 'A key for the north till', labels: { type: 'till-key', system: 'Till' } }, 'k1');
    const item = async () => (await findItem(w.t.ctx, w.ada.principal, 'DESK-2')).item;
    const accept = (n: string) => move(w.t.ctx, w.ada.principal, 'DESK-2', { to: 'accepted' }, n);
    const yes = async (n: string) => answerQuestion(w.t.ctx, cy.principal, 'DESK-2', { question: (await item()).questions.find((q) => q.approval)!.id, option: 'Approve' }, n);
    await expect(accept('k2')).rejects.toThrow(/cy/);
    expect(w.net.runs).toEqual([]);
    await yes('k3');
    await accept('k4');
    await w.ends('failed', 'No key left.');
    await accept('k5');
    expect(w.net.runs).toHaveLength(2);
    await w.ends('failed', 'No key left.');
    expect((await item()).questions.filter((q) => q.approval)).toEqual([]);
    await put(w.t.ctx, w.ada.principal, { item: 'DESK-2', labels: { system: 'Safe' } }, 'k6');
    await expect(accept('k7')).rejects.toThrow(/cy/);
    expect(w.net.runs).toHaveLength(2);
    await yes('k8');
    await accept('k9');
    expect(w.net.runs.at(-1)!.inputs).toMatchObject({ system: 'Safe' });
  });

  test('an accept with a value the action needs still unset names the label, and starts nothing', async () => {
    const w = await seeded();
    await put(w.t.ctx, w.ada.principal, { item: 'DESK-1', labels: { system: null } }, 'p2');
    await expect(w.accept()).rejects.toThrow(/Reset access needs System; set system/);
    expect(w.net.runs).toEqual([]);
    // The value may go with the accept, and no caller names a run as proof by hand.
    await expect(link(w.t.ctx, w.ada.principal, 'DESK-1', { rel: 'proof', target: 'run:orrery#r9' }, 'l1')).rejects.toThrow(/only ever waited on/);
    await w.accept({ labels: { system: 'Till' } });
    expect(w.net.runs[0]!.inputs).toMatchObject({ system: 'Till' });
  });
});
