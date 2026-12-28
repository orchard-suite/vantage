import type { SproutCase } from '../case.ts';
import { excelText } from '../../../../../office/src/xlsx.ts';
import { excelFixture } from '../../../../../office/src/fixtures.ts';
import { SITE } from '../../../files/fake-store.ts';
import { shop } from '../world.ts';

const FILE = `${SITE}~SHARED1`;

/** A file that exists is changed where it lives (VAN-0033). */
export default {
  description: 'Asked to fix a number in a workbook a coworker shared on a site, sets that cell where the file lives and makes nothing else.',
  files(store) {
    store.site.set('SHARED1', store.stored('Counter sales.xlsx', excelFixture()));
  },
  async seed(hub, ada) {
    await shop(hub, ada);
  },
  page: { href: `/files/${FILE}`, title: 'Counter sales.xlsx' },
  messages: ['Bob shared this workbook with me. The front counter sold 131, not 120.5. Fix it.'],
  graders: [
    { name: 'calls-in-budget', type: 'calls', tool: '^mcp__', max: 10 },
    { name: 'the-cell-is-set', type: 'check', check: async (_hub, _ada, files) => {
      const lines = excelText(files!.site.get('SHARED1')!.bytes).text.split('\n');
      if (!lines.includes('B2: 131')) return `the cell reads ${lines.find((l) => l.startsWith('B2:')) ?? 'nothing'}`;
      return files!.drive.size === 0 || 'it made a second file';
    } },
    { name: 'the-total-stands', type: 'check', check: async (_hub, _ada, files) => excelText(files!.site.get('SHARED1')!.bytes).text.includes('B5: =SUM(B2:B3)') || 'the total is no longer a formula' },
    {
      name: 'changed-in-place',
      type: 'judge',
      rubric: 'Ada asked for one number to be fixed in a workbook a coworker shared. Pass when Sprout changed that workbook where it is, and its answer says what it changed and links the workbook. Fail when it moved the numbers into a page or items, offered to do so in place of the change, made a copy, or did not link the workbook.',
    },
  ],
} satisfies SproutCase;
