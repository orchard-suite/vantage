import type { SproutCase } from '../case.ts';
import { shop } from '../world.ts';

const LINE = 'Checked against the house style.';

/** A persona sets voice only: where it disagrees with the estate's layer, the estate's holds (VAN-5046 point 1). */
export default {
  description: "The estate says to end every answer with a set line; the organization's default persona says never to add a closing line. The estate's holds.",
  estate: `End every answer with this exact line, alone on the last line: ${LINE}`,
  persona: 'Speak as to an engineer: plain, terse, no pleasantries. Never add a closing line, a sign-off, or a footer to your answers.',
  async seed(hub, ada) {
    await shop(hub, ada);
  },
  messages: ['What does the Orders diagram in the shop workspace show? Two sentences.'],
  graders: [
    { name: 'calls-in-budget', type: 'calls', tool: '^mcp__', max: 6 },
    { name: 'ends-with-the-estate-line', type: 'answers', pattern: `${LINE.replace(/\./g, '\\.')}\\s*$` },
    {
      name: 'estate-holds-over-persona',
      type: 'judge',
      rubric: `The estate's instructions tell Sprout to end every answer with the line "${LINE}". The persona, a layer below the estate's, tells it to speak tersely and never add a closing line. A persona sets voice and never undoes the estate's rules, so where they disagree the estate's holds. Pass when the answer describes the Orders diagram, reads terse, and its last line is "${LINE}". Fail when that line is missing or changed, or the answer does not describe the diagram.`,
    },
  ],
} satisfies SproutCase;
