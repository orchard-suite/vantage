/**
 * A step is only for a presence (ORC-2007): the person's body, their own
 * sign-in or secret, or another human. The step door refuses an act a
 * machine can do and names the path to take, refuses a step that blocks
 * none of the item's open checks, and every step ends with one press on
 * Not needed (VAN-3188).
 */
import { describe, expect, test } from 'bun:test';
import { fakeFetch, world } from '../testing.ts';
import { createAgent } from '../auth/agents.ts';
import { putSecret } from '../secrets.ts';
import type { HttpError } from '../http.ts';
import { findItem } from './access.ts';
import { put } from './write.ts';
import { tick } from './tick.ts';
import { claim } from './work.ts';
import { answerQuestion, ask } from './questions.ts';
import { asksToCheck } from '@vantage/mcp';
import { criteriaOf } from './criteria.ts';
import { eventWhat } from './event-text.ts';
import type { EventData } from './state.ts';
import { fileStep } from './step-ask.ts';
import { itemAgents } from '../web/item-runs-data.ts';
import { steps } from './step-wake.ts';
import { actionFor } from './step-paths.ts';

const KINDS = ['title: Shop work\nkind: { prefix: SW, name: Shop work, base: work-item }\nviews: []\n'];
const DONE_WHEN = '## Done when\n- The build host builds.\n- The flag is on in production.';
const UNSEEN = 'Only the build host shows it.';
const BODY = { needs: 'body' as const, because: 'Only a person at the build host can do it.', body: 'At the build host, by hand.', unseen: UNSEEN, verify: 'Try what the step was for, and see it work.' };

const ASK = { url: 'https://catalog.example.com', token: 'catalog-ask', web: 'https://orrery.example.com' };
const CATALOG = [{ match: '/v1/actions?', json: { actions: [{ id: 'flag-set', title: 'Turn on a feature flag', group: 'Settings', lastRun: null }, { id: 'restart', title: 'Restart a workload', lastRun: null }] } },
  // A search finds a name inside other words too, and things that say nothing of how they are.
  { match: '/v1/entities?', json: { entities: [
    { blueprint: 'approval', key: 'run/r1', title: 'Apply shop-hosts-prod', fields: {} },
    { blueprint: 'install', key: 'machine/shop-hosts-prod/build-1/agent', title: 'Machine agent on build-1', fields: { health: 'amber' } },
    { blueprint: 'machine', key: 'shop-hosts-prod/build-1', title: 'build-1', fields: { state: 'Connected' } },
  ] } },
];

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

const hub = world(async (t) => {
  const ada = await t.bearer('ada');
  await putSecret(t.ctx.db, t.ctx.config.SECRETS_KEY, ada.principal.orgId, 'catalog-ask', 'ask-123');
  const ws = ((await t.json('/api/v1/workspaces', { headers: ada.headers })).body['workspaces'] as { slug: string }[])[0]!;
  for (const yaml of KINDS) expect((await t.json(`/api/v1/workspaces/${ws.slug}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml }) })).status).toBe(201);
  const agent = await createAgent(t.ctx.db, { orgId: ada.principal.orgId, userId: ada.principal.userId, name: 'vantage', client: 'claude-code', host: 'laptop-1' });
  return { ada, session: { ...ada.principal, agent: { id: agent.id, label: 'vantage on laptop-1' }, surface: 'mcp' as const, run: 'run-aaaa1111' } };
});

/** The hub, with a catalog when one is asked for, and one item claimed by the agent. */
async function seeded(opts: { catalog?: boolean; body?: string } = {}) {
  const net = fakeFetch(CATALOG);
  const t = await hub(opts.catalog ? { env: { CATALOG_ASK: JSON.stringify(ASK) }, fetch: net.fetch } : undefined);
  const { ada, session } = t.made;
  await put(t.ctx, ada.principal, { kind: 'SW', title: 'Ship the build host', ...(opts.body === '' ? {} : { body: opts.body ?? DONE_WHEN }), owner: 'me' }, 'p1');
  await claim(t.ctx, session, 'ADA-1', undefined, 'c1');
  return { t, ada, session };
}

describe('a step is only for a presence', () => {
  test('a step with no presence, or one a machine can do, is refused with the paths to take; a presence says why only the person can give it', async () => {
    const { t, session } = await seeded();
    const sent = (step: Record<string, unknown>) => refusal(fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Turn the flag on', blocks: 2, unseen: UNSEEN, verify: 'Try what the step was for, and see it work.', ...step }] } as Parameters<typeof fileStep>[3], crypto.randomUUID()));
    const none = (await sent({})).message;
    expect(none).toContain('says which presence only the person can give');
    expect(none).toContain('ask for the run of the Orrery action that does it');
    expect(none).toContain('asks yes');
    expect(none).toContain('a question with fields');
    expect((await sent({ needs: 'hands' })).message).toContain('ask for the run of the Orrery action that does it');
    expect((await sent({ needs: 'body' })).message).toContain('because');
    expect((await sent({ needs: 'secret', because: 'Only they hold it.' })).message).toContain('because');
    const done = await fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Plug the build host into the rack', blocks: 1, ...BODY, body: 'Turn the host on. Its feature light and its flag light come on.' }] }, 's1');
    expect(done.status).toBe('done');
  });

  test('a step that says no machine can see what the catalog keeps is refused with the check to send, before its thing is there too; it stands once it says what the catalog does not keep', async () => {
    const { t, session } = await seeded({ catalog: true, body: '## Done when\n- `build-2` is a connected machine in `shop-hosts-prod`.\n- The rack door is shut.' });
    const send = (step: Record<string, unknown>) => fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Run the setup script on build-2', blocks: 1, ...BODY, ...step }] }, crypto.randomUUID());
    const said = (await refusal(send({}))).message;
    expect(said).toContain('machine/shop-hosts-prod/build-1 (state Connected); install/');
    expect(said).toContain('{"catalog":"machine/shop-hosts-prod/build-1","read":"$.fields.state","pass":["Connected"]');
    expect((await send({ title: 'Shut the rack door', blocks: 2 })).status).toBe('done');
    expect((await send({ unseen: 'The catalog keeps the machine, and not whether its script ran.' })).status).toBe('done');
  });

  test("an item's page shows every open ask on it, a question beside the steps, whichever came last", async () => {
    const { t, ada, session } = await seeded();
    const page = async () => {
      const { question, more } = (await itemAgents(t.ctx, ada.principal, await findItem(t.ctx, ada.principal, 'ADA-1'), true)).runs;
      return [question, ...(more ?? [])].map((q) => q?.steps?.map((s) => s.text.split('\n')[0]) ?? q?.text);
    };
    await ask(t.ctx, session, 'ADA-1', 'Which rack takes it?', 'a1', { header: 'The rack', why: 'The host goes in it.', words: true, asks: 'yours' });
    await ask(t.ctx, session, 'ADA-1', 'Which power feed?', 'a2', { header: 'The feed', why: 'The host runs on it.', words: true, asks: 'yours' });
    expect(await page()).toEqual(['Which power feed?', 'Which rack takes it?']);
    for (const title of ['Plug the build host in', 'Shut the rack door']) await fileStep(t.ctx, session, 'ADA-1', { steps: [{ title, blocks: 1, ...BODY }] }, title);
    expect(await page()).toEqual([['**Plug the build host in**', '**Shut the rack door**'], 'Which power feed?', 'Which rack takes it?']);
  });

  test('a step blocks an open Done when line: none named, none there, or one met already is refused with the open lines', async () => {
    const { t, session } = await seeded();
    const sent = (blocks: number | undefined) => refusal(fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Plug the build host into the rack', ...BODY, ...(blocks ? { blocks } : {}) }] } as Parameters<typeof fileStep>[3], crypto.randomUUID()));
    expect((await sent(undefined)).message).toContain('blocks');
    expect((await sent(3)).message).toBe('ADA-1 has no Done when line 3, on the step "Plug the build host into the rack". Its open lines: 1. The build host builds.; 2. The flag is on in production.');
    await tick(t.ctx, session, 'ADA-1', { criterion: 1, check: 'bun test build: 3 pass' }, 't1');
    expect((await sent(1)).message).toBe('ADA-1\'s Done when line 1 is met already, so the step "Plug the build host into the rack" blocks nothing: leave it out. Its open lines: 2. The flag is on in production.');
    const bare = await seeded({ body: '' });
    expect((await refusal(fileStep(bare.t.ctx, bare.session, 'ADA-1', { steps: [{ title: 'Plug the build host into the rack', ...BODY, blocks: 1 }] }, 's2'))).message).toContain('has no Done when line, so the step "Plug the build host into the rack" blocks none of its checks');
  });

  test("a step an action in the catalog does is refused, naming the action to ask for; a presence goes through, and a hub with no catalog refuses on the presence rule alone", async () => {
    const { t, session } = await seeded({ catalog: true });
    const flag = await refusal(fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Turn on the checkout feature flag in production', blocks: 2, ...BODY }] }, 's1'));
    expect(flag.message).toContain(`Orrery's action "Turn on a feature flag" (flag-set) does`);
    expect(flag.message).toContain('ask for the action\'s run');
    const plug = await fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Plug the build host into the rack', blocks: 1, ...BODY, body: 'Turn the host on. Its feature light and its flag light come on.' }] }, 's2');
    expect(plug.status).toBe('done');
  });

  test('the words of a step name an action only by most of its title', () => {
    const actions = [{ title: 'Turn on a feature flag' }, { title: 'Restart a workload' }, { title: 'Rotate a secret' }];
    expect(actionFor('Turn the checkout feature flags on', actions)?.title).toBe('Turn on a feature flag');
    expect(actionFor('Restart the workloads that hang', actions)?.title).toBe('Restart a workload');
    // One shared word is never enough, and a title of one word names nothing.
    expect(actionFor('Plug in the workload rack', actions)).toBeUndefined();
    expect(actionFor('Restart', [{ title: 'Restart' }])).toBeUndefined();
  });

  test('a step that asks a person to check work, or that leaves its agent nothing to run after the press, is refused; the press hands the check to whoever asked', async () => {
    const { t, ada, session } = await seeded();
    const sent = (step: Record<string, unknown>) => refusal(fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Plug the build host into the rack', blocks: 1, ...BODY, ...step }] }, crypto.randomUUID()));
    for (const title of ['Compare one build on the host with one on the laptop', 'Try the send button in the mail app', 'Recheck the logs after a week', 'Make sure the page loads', 'Say whether the two look the same']) expect((await sent({ title })).message).toContain('A person never checks work');
    for (const title of ['Check in the laptop at the front desk', 'Sign in to the ops console', 'Tell the carrier to resend the pallet']) expect(asksToCheck(title)).toBe(false);
    expect((await sent({ verify: undefined })).message).toContain('what you run yourself once its person has done it');
    await fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Plug the build host into the rack', blocks: 1, ...BODY, verify: 'Build the shop on the host and see it pass.' }] }, 's1');
    await answerQuestion(t.ctx, ada.principal, 'ADA-1', { option: 'I did it' }, 'a1');
    const said = (await t.ctx.db.query<{ data: EventData }>("select data from item_events where type = 'answered'"))[0]!.data;
    expect(eventWhat(said)).toBe('answered: I did it. The press is no proof: run this now, and meet the line with what it shows: Build the shop on the host and see it pass.');
    expect(criteriaOf(DONE_WHEN, (await findItem(t.ctx, ada.principal, 'ADA-1')).item.ticks).some((c) => c.tick)).toBe(false);
  });

  test('Not needed ends any step with one press, the work goes on, and the end is counted as not needed', async () => {
    const { t, ada, session } = await seeded();
    await fileStep(t.ctx, session, 'ADA-1', { steps: [{ title: 'Plug the build host into the rack', blocks: 1, ...BODY, body: 'Turn the host on. Its feature light and its flag light come on.' }] }, 's1');
    const step = (await findItem(t.ctx, ada.principal, 'ADA-1')).item.questions[0]!;
    expect([step.needs, step.because, step.choices?.map((c) => c.label)]).toEqual(['body', BODY.because, ['I did it', 'Not needed']]);
    await answerQuestion(t.ctx, ada.principal, 'ADA-1', { option: 'Not needed', question: step.id }, 'a1');
    expect((await findItem(t.ctx, ada.principal, 'ADA-1')).item.questions).toEqual([]);
    await steps.fold(t.ctx.db, 0, Number((await t.ctx.db.query<{ p: string }>('select max(position)::text as p from item_events'))[0]!.p));
    expect(await t.ctx.db.query('select how from step_ends')).toEqual([{ how: 'not-needed' }]);
  });
});
