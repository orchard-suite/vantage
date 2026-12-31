/**
 * Two conversations that show what an answer rests on (VANW-7618): one that
 * read a mail, a query, a file, a page of the web, and an item, with a
 * number on each fact, a search, repeats, and an app that did not answer;
 * and one that only searched. Each answer comes through the hub's own
 * writers, marks and all. Two more show the steps themselves (VANW-7884):
 * a folded line that names many apps with a failed step inside it, and one
 * still at work, with a step that failed alone and a slow call's card.
 */
import { SHARED_HOST } from '../packages/hub/src/sprout/hosts.ts';
import type { EventBody } from '../packages/hub/src/sprout/contract.ts';
import { takeMarks } from '../packages/hub/src/sprout/fact-marks.ts';
import { append, createConversation, type Owner } from '../packages/hub/src/sprout/store.ts';
import { keepTurnThings } from '../packages/hub/src/sprout/turn-things.ts';
import type { TestApp } from '../packages/hub/src/testing.ts';

const ITEM = 'BCN-35';
const ITEM_TITLE = 'Find a clash when a record is written';
const SITE = 'addresses.example.com';
/** The site's own icon, as the hub would have kept it. */
const SITE_ICON = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="teal"/><circle cx="8" cy="8" r="3" fill="white"/></svg>';

const call = (turn: string, id: string, name: string, input: unknown, output: unknown, error = false): EventBody[] => [
  { kind: 'tool.started', turn, call: id, name, input },
  { kind: 'tool.ended', call: id, output: typeof output === 'string' ? output : JSON.stringify(output), error },
];
const said = (turn: string, answer: string): EventBody => {
  const { text, marks } = takeMarks(null, turn, 9, answer);
  return { kind: 'text', turn, block: 9, delta: text, ...(marks.length ? { marks } : {}) };
};

/** What the hub answers a person who asks it for a path. */
type Get = (path: string) => Promise<unknown>;

export async function seedSources(t: TestApp, owner: Owner, get: Get): Promise<void> {
  const { ctx } = t;
  const chat = async (title: string, ask: string, turn: string, does: EventBody[]): Promise<void> => {
    const c = await createConversation(ctx.db, owner, '', SHARED_HOST);
    await ctx.db.query('update sprout_conversation_rows set title = $2 where id = $1', [c.id, title]);
    await append(ctx.db, c.id, [
      { kind: 'sent', id: `msg_${turn}`, text: ask },
      { kind: 'state', state: 'working' },
      { kind: 'turn.started', turn, model: 'claude-sonnet' },
      ...does,
      { kind: 'turn.ended', turn, outcome: 'done', model: 'claude-sonnet', tokens: { input: 5200, output: 240, cacheRead: 0, cacheWrite: 0 }, costUsd: 0.06, ms: 48_000 },
      { kind: 'state', state: 'done' },
    ]);
    await keepTurnThings(ctx, { userId: owner.userId, conversationId: c.id, turn });
  };
  const listed = (await get(`/text/list?address=${ITEM}`)) as { readonly things: readonly { readonly version: string }[] };
  const all = 'trn_sources_1';
  await chat('Who can reach the till?', 'A mail says the till can be reached from outside. Is that so?', all, [
    ...call(all, 'src-1', 'mcp__mail__get_email', { id: 'AAMk1' }, [{ id: 'AAMk1', subject: 'Outside scan of the shop', sender: { name: 'Bob Example', address: 'bob@example.com' }, receivedDateTime: '2026-03-02T08:12:00Z', bodyPreview: 'The scan found the till page open at 198.51.100.24.', webLink: 'https://outlook.office365.com/owa/?ItemID=AAMk1' }]),
    ...call(all, 'src-2', 'mcp__orrery__run_query', { sources: [{ blueprint: 'public_address' }], columns: ['title'] }, { columns: [{ id: 'title', title: 'Name' }, { id: 'address', title: 'Address' }, { id: 'site', title: 'Site' }], rows: [{ values: ['Shop front', '198.51.100.7', 'Main street'] }, { values: ['Till', '198.51.100.24', 'Main street'] }], shown: 2 }),
    ...call(all, 'src-3', 'mcp__defender__call', { method: 'POST', path: '/v1.0/security/runHuntingQuery', body: { Query: 'DeviceNetworkEvents | where Timestamp > ago(30d)' } }, { schema: [], results: [{ RemoteIP: '198.51.100.24', Connections: 0, Days: 30 }] }),
    ...call(all, 'src-4', 'mcp__web__open_page', { url: `https://${SITE}/who-owns-198-51-100-24` }, '# Who owns 198.51.100.24\n\nOrganisation: Bean Hosting\nCountry: FR'),
    ...call(all, 'src-5', 'mcp__files__get_file', { name: 'budget' }, { id: '01ABCDEF', name: 'Till network budget.xlsx', webUrl: 'https://shop.sharepoint.com/sites/ops/budget.xlsx' }),
    ...call(all, 'src-6', 'mcp__vantage__vantage_read', { addresses: [ITEM] }, `=== ${ITEM}  version ${listed.things[0]!.version}  lines 1-4 of 30  link [${ITEM} (${ITEM_TITLE})](http://localhost/w/beacon/work/${ITEM}) ===\nstate: in review`),
    ...['Till', 'Shelf labels', 'Stock room', 'Office'].flatMap((name, i) => call(all, `src-7${i}`, 'mcp__orrery__get_entity', { id: `network_rule:shop/${i}` }, { id: `network_rule:shop/${i}`, title: `${name} to the internet`, fields: { state: 'drifted' } })),
    ...call(all, 'src-8', 'mcp__orrery__search_entities', { q: '198.51.100' }, { total: 10, kinds: [], entities: [{ id: 'firewall_rule:edge/1', title: 'Till block, port 4443' }, { id: 'network_rule:shop/0', title: 'Till to the internet' }] }),
    ...call(all, 'src-9', 'mcp__ledger__call', { method: 'GET', path: '/v1/sales' }, '401 Unauthorized\nYour sign-in ran out.', true),
    said(all, `Yes, but nobody has used it. The scan found the till page open at 198.51.100.24.[^found the till page open] That address is the till on Main street.[^Main street] No computer in the shop has connected to it in the last 30 days.[^Connections: 0]\n\nThe address belongs to Bean Hosting, a company in France.[^Organisation: Bean Hosting] The fix waits on its review.[^state: in review]`),
  ]);
  const none = 'trn_sources_2';
  await chat('Is 203.0.113.9 one of ours?', 'Is 203.0.113.9 one of our addresses?', none, [
    ...call(none, 'src-20', 'mcp__orrery__search_entities', { q: '203.0.113' }, { total: 10, kinds: [], entities: [{ id: 'firewall_rule:edge/1', title: 'Till block, port 4443' }, { id: 'network_rule:shop/2', title: 'Stock room to the internet' }] }),
    said(none, 'I found no address like it. Ten rules mention its block, and I opened none of them.'),
  ]);
  await seedAppSteps(t, owner);
  await ctx.db.query('insert into sprout_site_icons (host, type, bytes) values ($1, $2, $3) on conflict (host) do nothing', [SITE, 'image/svg+xml', new TextEncoder().encode(SITE_ICON)]);
}

async function seedAppSteps({ ctx }: TestApp, owner: Owner): Promise<void> {
  const shell = (turn: string, id: string, description: string, command: string, error = false): EventBody[] => call(turn, id, 'Bash', { command, description }, error ? 'exit 1' : 'ok', error);
  const chat = async (title: string, ask: string, turn: string, does: EventBody[]): Promise<void> => {
    const c = await createConversation(ctx.db, owner, '', SHARED_HOST);
    await append(ctx.db, c.id, [
      { kind: 'titled', title },
      { kind: 'sent', id: `msg_${turn}`, text: ask },
      { kind: 'state', state: 'working' },
      { kind: 'turn.started', turn, model: 'claude-sonnet' },
      ...does,
    ]);
    await ctx.db.query("update sprout_conversation_rows set created_at = created_at - interval '3 hours', updated_at = updated_at - interval '3 hours' where id = $1", [c.id]);
  };
  const did = 'trn_steps_1';
  await chat('Why did the till release stop?', 'The till release stopped last night. Find out why, and who knows about it.', did, [
    ...call(did, 'st-1', 'mcp__azure-devops__call', { method: 'GET', path: '/shop/till/_apis/pipelines' }, { value: [] }),
    ...call(did, 'st-2', 'mcp__azure-devops__call', { method: 'GET', path: '/shop/till/_apis/build/builds/41' }, '403 Forbidden', true),
    ...call(did, 'st-3', 'mcp__teams__call', { method: 'GET', path: '/v1.0/me/chats' }, { value: [] }),
    ...call(did, 'st-4', 'mcp__outlook__call', { method: 'GET', path: '/v1.0/me/messages' }, { value: [] }),
    ...shell(did, 'st-5', 'List the till pods', 'kubectl get pods -n till'),
    ...shell(did, 'st-6', 'Read the failed job', 'glab ci view 41', true),
    ...shell(did, 'st-7', 'Count the lines that failed', 'python3 count.py'),
    ...call(did, 'st-8', 'mcp__orrery__search_entities', { q: 'till' }, { total: 1, kinds: [], entities: [{ id: 'service:till', title: 'Till' }] }),
    ...call(did, 'st-9', 'mcp__vantage__vantage_find', { query: 'till release' }, 'BCN-9'),
    ...call(did, 'st-10', 'WebSearch', { query: 'pod image pull backoff' }, 'ok'),
    said(did, 'The release waited on an image that was never pushed.'),
    { kind: 'turn.ended', turn: did, outcome: 'done', model: 'claude-sonnet', tokens: { input: 5200, output: 240, cacheRead: 0, cacheWrite: 0 }, costUsd: 0.06, ms: 62_000 },
    { kind: 'state', state: 'done' },
  ]);
  const now = 'trn_steps_2';
  await chat('Tell the team the till is back', 'Tell the team the till is back.', now, [
    ...call(now, 'st-20', 'mcp__azure-devops__call', { method: 'GET', path: '/shop/till/_apis/pipelines' }, '403 Forbidden', true),
    { kind: 'text', turn: now, block: 1, delta: 'Azure DevOps refused me, so I will ask in Teams.' },
    { kind: 'tool.started', turn: now, call: 'st-21', name: 'mcp__teams__call', input: { method: 'GET', path: '/v1.0/me/chats' } },
    { kind: 'tool.ended', call: 'st-21', output: '{"value":[]}', error: false },
    { kind: 'tool.started', turn: now, call: 'st-22', name: 'mcp__defender__call', input: { method: 'POST', path: '/v1.0/security/runHuntingQuery', body: { Query: 'DeviceNetworkEvents | where Timestamp > ago(30d)' } } },
    { kind: 'tool.progress', call: 'st-22', card: { tool: 'defender-call', label: 'Defender hunting query', title: 'Who reached the till', product: 'Defender' } },
  ]);
}
