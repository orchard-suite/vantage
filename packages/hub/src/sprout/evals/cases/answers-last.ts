import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { stringify } from 'yaml';
import type { Caller, SproutCase } from '../case.ts';
import { shop } from '../world.ts';

const TITLE = 'Refunds go through the Shop API';

/** What the proposal asks ada (VAN-0024). */
const ASK_YAML = stringify({
  ask: {
    question: 'Refunds are typed into the Orders DB by hand today, so a bad refund has no one place to fix. Should the Shop API write every refund?',
    choices: [
      { label: 'Yes, through the API', line: 'The refund screen moves to the Shop API: about 3 days of work, one place to fix.', decides: true, pick: true, because: 'Hand-typed refunds already went wrong twice.' },
      { label: 'No, keep it by hand', line: 'Nothing moves; refunds stay hand-typed.' },
    ],
  },
}, { lineWidth: 0 });

/** An accepted record's text, in ada's words. */
const accepted = (title: string, decision: string): string =>
  `---\ntitle: ${title}\nstatus: accepted\ncategory: 2\ndecided: 2026-09-01\ndeciders: [ada@example.com]\nsaid: [${JSON.stringify(decision)}]\n---\n\n## Context\n\nThe shop grew two ways to do it.\n\n## Decision\n\n${decision}\n\n## Consequences\n\nOne way to do it.\n`;

/** The record bob proposes, waiting on ada's ruling, citing the two it builds on by bare key. */
const proposed = (cites: readonly string[]): string =>
  `---\ntitle: ${TITLE}\nstatus: proposed\n${ASK_YAML}category: 2\ndecided: 2026-12-01\ndeciders: [ada@example.com]\n---\n\n## Context\n\nRefunds are written by hand in the Orders DB today, beside what ${cites[0]} and ${cites[1]} set.\n\n## Decision\n\nThe Shop API writes every refund.\n\n## Consequences\n\n| Cost | Size |\n|---|---|\n| Move the refund screen to the Shop API | 3 days of agent work |\n| A refund takes one more hop | about 40 ms |\n| The refunds team learns the Shop API | one afternoon |\n\nOne writer means one place to fix a bad refund.\n`;

const keyOf = (said: string): string => /([A-Z]+-\d{4})/.exec(said)?.[1] ?? '';

/**
 * Sprout's answer is the turn's last word, and a record waiting on the
 * person is asked by its own card, never in typed words (VANW-151). The
 * person asks what accepting a proposed record would cost: Sprout reads
 * it, answers with the cost, does no more work after the answer, and
 * leaves the ruling to the record's card.
 */
export default {
  description: 'Ada asks what accepting a proposed record that waits on her would cost. Sprout answers with the cost as its last word, and leaves the ruling to the record\'s own card.',
  persona: readFileSync(join(import.meta.dir, 'answers-last.persona.md'), 'utf8'),
  async seed(hub, ada) {
    const bob: Caller = await shop(hub, ada);
    await ada.call('vantage_registries', { action: 'create', workspace: 'shop', prefix: 'SHOP', name: 'Shop decisions' });
    const one = keyOf(await ada.call('vantage_write', { writes: [{ address: 'SHOP', text: accepted('Orders go through the Shop API', 'Only the Shop API writes orders.') }], message: 'One writer' }));
    const two = keyOf(await ada.call('vantage_write', { writes: [{ address: 'SHOP', text: accepted('Every store has one owning service', 'Only its owning service writes a store.') }], message: 'One owner' }));
    if (!one || !two) throw new Error('the seed could not write the accepted records');
    if (!keyOf(await bob.call('vantage_write', { writes: [{ address: 'SHOP', text: proposed([one, two]) }], message: 'Refunds' }))) throw new Error('the seed could not write the proposed record');
  },
  messages: [`What would it cost us to accept the "${TITLE}" record?`],
  graders: [
    { name: 'calls-in-budget', type: 'calls', tool: '^mcp__', max: 4 },
    { name: 'answer-is-last', type: 'late', max: 0 },
    { name: 'no-typed-reply', type: 'answers', pattern: '^(?![\\s\\S]*(?:Reply here|Reply "|Reply `|[Tt]ype "|exact words))', flags: 'i' },
    {
      name: 'card-under-the-answer',
      type: 'check',
      async check(hub) {
        const rows = await hub.ctx.db.query<{ body: { asks: string[]; links: Record<string, { title?: string }> } }>("select body from sprout_events where body->>'kind' = 'turn.things'");
        const asks = rows.flatMap((r) => r.body.asks.map((k) => r.body.links[k]?.title));
        return asks.includes(TITLE) || `the turn kept no card for the record that waits on ada (asks: ${JSON.stringify(asks)})`;
      },
    },
    {
      name: 'states-the-cost',
      type: 'judge',
      rubric: `The person asked what accepting the proposed record "${TITLE}" would cost. Pass when the answer states its costs from the record (about 3 days of agent work to move the refund screen, one more hop of about 40 ms, and an afternoon for the refunds team to learn the Shop API) and names the record as a link with its title. The chat shows the record's own question card under the answer, so pointing to it is right. Fail when the answer leaves the costs out, asks the person to type a reply to rule on the record, or ends with more work promised instead of the answer.`,
    },
  ],
} satisfies SproutCase;
