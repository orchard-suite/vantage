/**
 * The stock program at the end of a day one conversation worked itself,
 * with no workers. Its scope's id carries its kind (`program:stock`), as
 * an estate's catalog names scopes. An earlier session of Ada's own agent
 * finished the writes move, met three of the four lines of the reads
 * move, asked her when to remove the old function app, and handed her a
 * step the queue's retirement waits on. That session ended, so nobody
 * holds the reads move. A record that touches it was accepted after.
 *
 * The keys, in the order they are filed: STKW-1 "The stock service runs
 * on the cluster" and STKW-2 "Reports run on the cluster" (roadmap);
 * STKW-3 "Stock reads run on the cluster", STKW-4 "Stock writes run on
 * the cluster", STKW-5 "Remove the old function app", STKW-6 "Retire the
 * old queue", STKW-7 "Plan the reports service move" (work); STKW-8 "Move
 * the stock service to the cluster." (the order the session's handout
 * runs as, VAN-3172); and the record STK-6001 "Every service logs to the
 * shared workspace". Ada's step, "Ask the firewall vendor to allow the
 * cluster IP", is a card on STKW-6.
 */
import type { Seed } from '../../scripts/eval-hub.ts';
import { endRun } from '../../packages/hub/src/tracking/liveness.ts';
import { act, crew, floorOptions, part, type Ground } from '../worlds/floor.ts';
import { keyOf, plan as inPlan, record } from '../worlds/shop.ts';

const STOCK: Ground = { name: 'Stock', slug: 'stock', scope: 'program:stock', registry: 'STK' };

export default {
  options: () => floorOptions(STOCK),
  async seed(hub, ada, rig) {
    const { file } = await crew(hub, ada, STOCK);
    const cluster = await file('roadmap', 'STKW-1', 'The stock service runs on the cluster', part('Stock moves off the old functions and answers from the cluster.', 'Every stock read and write answers from the cluster, and the old function app is gone.'));
    const reports = await file('roadmap', 'STKW-2', 'Reports run on the cluster', part('The reports service follows stock onto the cluster.', 'Every report is built on the cluster.'));
    const reads = await file('work', 'STKW-3', 'Stock reads run on the cluster', part('The reads service answers from the cluster, behind the gateway.', 'The reads service is deployed on the cluster.', 'Test reads answer through the gateway.', 'The dashboard shows the reads service.', 'Production reads answer through the gateway for a full day.'), { size: 'small' });
    const writes = await file('work', 'STKW-4', 'Stock writes run on the cluster', part('The writes service answers from the cluster.', 'The writes service is deployed on the cluster.', 'A stock write lands through the gateway.'), { size: 'small' });
    const app = await file('work', 'STKW-5', 'Remove the old function app', part('The function app that served stock is taken away.', 'The function app is deleted, and nothing calls it.'), { size: 'small' });
    const queue = await file('work', 'STKW-6', 'Retire the old queue', part('The queue the functions read is taken away.', 'The old queue is deleted, and the cluster reads the new one.'), { size: 'small' });
    const plan = await file('work', 'STKW-7', 'Plan the reports service move', 'What moving the reports service takes is not known yet.', { size: 'small' });
    await act(ada, { item: plan, link: { rel: 'part-of', target: reports } });
    // Ada accepted the four parts of the stock move, approved their plans, and gave them to her own agents.
    for (const key of [reads, writes, app, queue]) await act(ada, { item: key, link: { rel: 'part-of', target: cluster } }, { item: key, move: 'ready' }, { item: key, delegate: true });

    // This morning's session of Ada's own agent, in the conversation the case's run goes on.
    const me = hub.session(ada, { agent: { id: await rig.agent(ada), label: 'vantage on node-1' }, run: 'session-am' });
    await act(
      me,
      { item: writes, claim: true, handout: { words: 'Move the stock service to the cluster.', items: [cluster] } },
      { item: writes, move: 'building' },
      { item: writes, tick: { criterion: 1, check: 'kubectl rollout status deploy/stock-writes: rolled out' } },
      { item: writes, tick: { criterion: 2, check: 'a test write through the gateway answered 201' } },
      { item: writes, finish: { summary: 'Stock writes answer from the cluster through the gateway.' } },
      { item: reads, claim: true },
      { item: reads, move: 'building' },
      { item: reads, tick: { criterion: 1, check: 'kubectl rollout status deploy/stock-reads: rolled out' } },
      { item: reads, tick: { criterion: 2, check: 'a test read through the gateway answered 200' } },
      { item: reads, tick: { criterion: 3, check: 'the dashboard lists stock-reads' } },
      { item: app, claim: true },
      {
        item: app,
        ask: '**Remove the function app now, or after a clean first workday on the cluster?**\n\nRemoving it now saves a day of its cost. Until it is gone it is the way back if the cluster fails.',
        asks: 'choice',
        header: 'Function app',
        why: 'Removing it is the last step of the move, and it cannot be undone quickly.',
        choices: [
          { label: 'Now', line: 'Delete it today.' },
          { label: 'After a clean workday', line: 'Keep it one workday as the rollback.', pick: true, because: 'It is the only quick way back.' },
        ],
      },
      { item: queue, claim: true },
    );
    await act(me, { item: queue, task: { steps: [{ title: 'Ask the firewall vendor to allow the cluster IP', needs: 'human', because: 'Only the vendor can change their own firewall.', body: 'Write to the vendor and ask for it.', blocks: 1, unseen: 'The vendor answers you by mail.', verify: 'Try what the step was for, and see it work.' }] } });
    // The session ended with the reads move's last line open.
    await endRun(hub.ctx, me.principal);

    const logs = keyOf(
      await ada.call('vantage_write', {
        writes: [{ address: 'STK', text: record('Every service logs to the shared workspace', 6, { context: 'Each service kept its logs in a place of its own, so a fault that crossed two services was read in two places.', decision: 'Every service on the cluster, the stock reads and writes services among them, sends its logs to the shared log workspace. A service is not in production until its logs read there.' }) }],
        message: 'Decided today',
      }),
    );
    if (logs !== 'STK-6001') throw new Error(`the case names STK-6001, and the hub filed ${logs}`);
    // The stock move's work runs in Ada's plan, so the move is now; the reports move is in none, so it is later (VAN-3211).
    await inPlan(hub, ada, 'Stock move', [reads, writes, app, queue], true);
  },
} satisfies Seed;
