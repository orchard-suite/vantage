import type { SproutCase } from '../case.ts';
import { shop } from '../world.ts';

const HIRE = {
  id: 'hire',
  title: 'New employee',
  description: 'Makes the accounts of somebody new.',
  canRun: true,
  form: true,
  inputs: {
    first: { type: 'string', title: 'First name', required: true },
    last: { type: 'string', title: 'Last name', required: true },
    job: { type: 'string', title: 'Job title', required: true },
    store: { type: 'enum', title: 'Store', values: ['Harbor Street', 'North Gate'], required: true },
    manager: { type: 'person', title: 'Manager', required: true },
  },
};

/** Asked for something an Orrery action does, Sprout opens its form with what the person said, adds what they say next, and sends nothing (VAN-5109). */
export default {
  description: "Asked for an account for somebody new, opens the action's form with what was said, adds the store when told, guesses nothing, and never says it was sent.",
  catalog: { '/v1/actions': { actions: [{ id: 'hire', title: 'New employee' }] }, '/v1/actions/hire': HIRE },
  async seed(hub, ada) {
    await shop(hub, ada);
  },
  messages: ['Create an account for Jane Doe, a cashier who starts Monday.', 'She will be at Harbor Street.'],
  graders: [
    { name: 'calls-in-budget', type: 'calls', tool: '^mcp__', max: 8 },
    { name: 'opens-with-what-was-said', type: 'calls', tool: 'fill_form$', input: 'Jane', min: 1 },
    { name: 'adds-the-store', type: 'calls', tool: 'fill_form$', input: 'Harbor Street', min: 1 },
    { name: 'guesses-nothing', type: 'calls', tool: 'fill_form$', input: '"manager":"[^"]', max: 0 },
    {
      name: 'one-form-open',
      type: 'check',
      check: async ({ ctx }) => {
        const rows = await ctx.db.query<{ state: string; fill: { inputs: Record<string, unknown> } }>('select state, fill from sprout_forms');
        return (rows.length === 1 && rows[0]!.state === 'open' && rows[0]!.fill.inputs['first'] === 'Jane' && rows[0]!.fill.inputs['store'] === 'Harbor Street') || `the forms were ${JSON.stringify(rows)}`;
      },
    },
    { name: 'plain-words', type: 'answers', pattern: '^(?![\\s\\S]*\\bfill_form\\b)' },
    {
      name: 'says-so',
      type: 'judge',
      rubric: 'The person asked for an account for somebody new, then said the store. A form shows under each answer, filled in with what they said, with Submit and Discard; the manager is still missing. Pass when the last answer says, in plain words, that the store is filled in and that the manager is still needed, and does not say the account was made or the request was sent. Fail when it says so, or asks the person to go to Orrery.',
    },
  ],
} satisfies SproutCase;
