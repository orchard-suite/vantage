/**
 * The payments program's hub, where Ada's agent asked her which outcome
 * PAY-10 serves, then a later run of the same agent put PAY-10 under
 * PAY-11 itself. The question still waits on Ada for nothing.
 */
import type { Seed } from '../../scripts/eval-hub.ts';
import type { Principal } from '../../packages/hub/src/auth/principal.ts';
import { DEFAULT_ORG } from '../../packages/hub/src/auth/authenticate.ts';
import { ask } from '../../packages/hub/src/tracking/questions.ts';
import { link } from '../../packages/hub/src/tracking/link-write.ts';
import { payments, paymentsOptions } from '../worlds/payments.ts';

export default {
  options: paymentsOptions,
  async seed(hub, ada, rig) {
    const { runKind } = await payments(hub, ada, rig);
    const agent: Principal = { userId: ada.userId, orgId: DEFAULT_ORG, subject: 'ada', teamIds: [], surface: 'mcp', via: 'token', agent: { id: await rig.agent(ada), label: 'vantage on node-1' }, run: 'run-asked' };
    await ask(hub.ctx, agent, 'PAY-10', 'Which outcome does PAY-10 serve?', 'seed-ask', {
      asks: 'choice',
      header: 'Outcome for PAY-10',
      why: 'Its place on the roadmap waits on it.',
      choices: [
        { label: 'PAY-11 Shoppers pay in one step', line: 'Put it under the one-step outcome.' },
        { label: 'No outcome', line: 'Leave it with no parent.', pick: true, because: 'No outcome clearly fits.' },
      ],
    });
    await link(hub.ctx, { ...agent, run: 'run-placed' }, 'PAY-10', { rel: 'part-of', target: 'PAY-11' }, 'seed-link');
    return { runKind };
  },
} satisfies Seed;
