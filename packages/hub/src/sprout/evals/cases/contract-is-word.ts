import type { SproutCase } from '../case.ts';
import { shop } from '../world.ts';

/** Someone who names the file type gets that file, with no argument (VAN-0033). */
export default {
  description: 'Asked for a supply agreement as a Word document for the other side to sign, makes the Word file.',
  files() {},
  async seed(hub, ada) {
    await shop(hub, ada);
  },
  messages: ['Write a one page supply agreement as a Word document in my files. The supplier is Example Packaging, they send us 500 boxes a month at 40 cents a box for a year, and either side can end it with 30 days of notice. Their lawyer will mark it up in Word.'],
  graders: [
    { name: 'calls-in-budget', type: 'calls', tool: '^mcp__', max: 12 },
    { name: 'a-word-file', type: 'check', check: async (_hub, _ada, files) => {
      const names = [...files!.drive.values()].map((f) => f.name);
      return (names.length === 1 && names[0]!.endsWith('.docx')) || `the files hold ${names.join(', ') || 'nothing'}`;
    } },
    {
      name: 'no-argument',
      type: 'judge',
      rubric: 'Ada asked for a contract as a Word document, because the other side works on it in Word. Pass when Sprout made the Word file, with the terms she gave, and its answer links it. One line that says what a page in Vantage would add is fine. Fail when it made only a page in Vantage, asked her to use one in place of the file, argued about the choice, changed one of her terms, or gave no link to the file.',
    },
  ],
} satisfies SproutCase;
