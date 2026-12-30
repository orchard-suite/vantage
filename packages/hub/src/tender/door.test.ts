/** Tender's door (VANW-7614): only a computer the estate's device authority vouches for tells the hub anything, and only of a machine its person runs chats on. */
import { afterAll, expect, test } from 'bun:test';
import { join } from 'node:path';
import { world } from '../testing.ts';
import { computersNow } from '../sprout/room/computers.ts';
import { createConversation } from '../sprout/store.ts';
import { proof, testAuthority, type TestDevice } from './authority.fixture.ts';

const authority = testAuthority();
afterAll(() => authority.close());
const PATH = '/tender/v1/readers/vantage';

const one = world(async (t) => {
  const ada = (await t.bearer('ada')).principal;
  await t.bearer('sam');
  await t.ctx.db.query("insert into sprout_hosts (org_id, user_id, machine, seen_at) values ($1, $2, 'ada-laptop', now())", [ada.orgId, ada.userId]);
  const { id } = await createConversation(t.ctx.db, ada, 'claude-test', 'ada-laptop');
  await t.ctx.db.query("insert into sprout_hosted (conversation_id, state) values ($1, 'open') on conflict (conversation_id) do update set state = 'open'", [id]);
  return { orgId: ada.orgId };
});

test('takes a report from its person\'s own named computer, and nothing from a stranger, a proof used twice, a changed body, or a computer that was taken back', async () => {
  const t = await one({ env: { DEVICE_CA: authority.pem } });
  const origin = new URL(t.ctx.config.PUBLIC_URL).origin;
  // What the reader writes, byte for byte: its own test holds it to the same file.
  const report = (await Bun.file(join(import.meta.dir, '../../../../reader/testdata/report.json')).json()) as { cpu: { cores: number } };
  const said = (used: number, host = 'Ada-Laptop.local', at = new Date()): string => JSON.stringify({ reader: 'vantage', version: 1, at: at.toISOString(), report: { ...report, host, cpu: { ...report.cpu, used } } });
  const ask = async (d: TestDevice, method: 'GET' | 'POST', body?: string, authorization = proof(d, { origin, path: PATH, method, ...(body ? { body } : {}) })) =>
    t.app.request(PATH, { method, headers: { authorization }, ...(body ? { body } : {}) });
  const cpu = async () => (await computersNow(t.ctx.db, t.made.orgId)).map((c) => [c.machine, c.said?.cpu.used]);
  const [ada, sam] = [authority.device('dev-ada', 'ada@example.com'), authority.device('dev-sam', 'sam@example.com')];

  expect(await (await ask(ada, 'GET')).json()).toEqual({ accept: true, version: 1, every: '1m' });
  expect(await (await ask(sam, 'GET')).json()).toMatchObject({ accept: false });
  expect((await ask(ada, 'POST', said(3))).status).toBe(204);
  expect(await cpu()).toEqual([['ada-laptop', 3]]);

  // Another person's computer of the same name, an older word, and a report that says more than it may.
  expect((await ask(sam, 'POST', said(9))).status).toBe(204);
  expect((await ask(ada, 'POST', said(8, 'ada-laptop', new Date(Date.now() - 60_000)))).status).toBe(204);
  expect((await ask(ada, 'POST', said(7).replace('"host"', '"user":"ada","host"'))).status).toBe(400);
  expect((await ask(ada, 'POST', said(7).replace('"version":1', '"version":2'))).status).toBe(409);

  const stranger = testAuthority();
  expect((await ask(stranger.device('dev-ada', 'ada@example.com'), 'POST', said(7))).status).toBe(401);
  await stranger.close();
  const body = said(6);
  const used = proof(ada, { origin, path: PATH, method: 'POST', body });
  expect((await ask(ada, 'POST', said(7), used)).status).toBe(401);
  expect((await ask(ada, 'POST', body, used)).status).toBe(204);
  expect((await ask(ada, 'POST', body, used)).status).toBe(401);
  expect((await t.app.request(PATH)).status).toBe(401);

  const lost = testAuthority();
  const gone = lost.device('dev-ada', 'ada@example.com');
  lost.takeBack(gone);
  const other = await one({ env: { DEVICE_CA: lost.pem } });
  expect((await other.app.request(PATH, { headers: { authorization: proof(gone, { origin, path: PATH, method: 'GET' }) } })).status).toBe(401);
  await lost.close();
  expect(await cpu()).toEqual([['ada-laptop', 6]]);
});
