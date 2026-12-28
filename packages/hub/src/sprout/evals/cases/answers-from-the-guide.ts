import type { SproutCase } from '../case.ts';

/** Asked how to do something in Vantage, Sprout reads the guide this version ships and answers from it, with its link. */
export default {
  description: "Asked how to turn a few items into a plan, reads Vantage's own guide and answers with its steps and a link to the page.",
  async seed() {},
  messages: ['How do I pick a few items here and have agents work them as one plan?'],
  graders: [
    { name: 'reads-the-guide', type: 'calls', tool: 'vantage_(find|read|outline)$', input: 'help', min: 1 },
    { name: 'calls-in-budget', type: 'calls', tool: '.', max: 6 },
    { name: 'changes-nothing', type: 'calls', tool: 'vantage_(patch|write|delete|comment|item)$', max: 0 },
    {
      name: 'answers-from-the-guide',
      type: 'judge',
      rubric:
        'The guide says: open Orchestrate, then Work; tick the items; press Plan these; the picks open as a new plan; then Start puts agents on it. Pass when the answer gives those steps in that order in its own words and links a page of the guide (an address with /guide/ in it). Fail when it names a button or a page the guide does not, leaves out ticking the items or starting the plan, or gives no link to the guide.',
    },
  ],
} satisfies SproutCase;
