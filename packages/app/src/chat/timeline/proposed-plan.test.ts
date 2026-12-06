// upstream: t3code timeline.plan@93fe0b6f6c4544437916a8a9c025bf601ca6a4d4
import { describe, expect, it } from 'bun:test';
import { buildCollapsedProposedPlanPreviewMarkdown, proposedPlanTitle, stripDisplayedPlanMarkdown } from './proposed-plan.ts';

it('takes the plan title from headings outside code', () => {
  for (const [open, inner, close] of [
    ['```bash', '~~~', '```'],
    ['~~~bash', '```', '~~~'],
    ['````bash', '```', '````'],
    ['```html', '<!--', '```'],
    ['```md', '```\u00a0', '``` \t'],
    ['```md\u2028', 'example', '```'],
  ]) {
    const code = `${open}\n# Back up database\n${inner}\n# Still code\n${close}\n`;
    expect(proposedPlanTitle(`${code}\n## Real Plan Title\n`)).toBe('Real Plan Title');
  }
  expect(proposedPlanTitle('```bash\n# Back up database\n')).toBeNull();
  expect(proposedPlanTitle('\t# Back up database\n\n## Real Plan Title')).toBe('Real Plan Title');
});

it('strips the displayed plan title and summary after leading blank lines', () => {
  const markdown = '\r\n# My Plan\r\n\r\n## Summary\r\n\r\nBody text';
  expect(proposedPlanTitle(markdown)).toBe('My Plan');
  expect(stripDisplayedPlanMarkdown(markdown)).toBe('Body text');
});

describe('buildCollapsedProposedPlanPreviewMarkdown', () => {
  it.each(['node smoke-check.mjs'])(
    'keeps an exact-fit preview with %s in the code example',
    (example) => {
      const body = Array.from({ length: 7 }, (_, index) => `Step ${index + 1}`).join('\n');
      const plan = ['```sh', example, '```', '', '# Release plan', '', body].join('\n');
      const displayed = stripDisplayedPlanMarkdown(plan);
      expect(buildCollapsedProposedPlanPreviewMarkdown(plan, { maxLines: 10 })).toBe(displayed);
      expect(
        buildCollapsedProposedPlanPreviewMarkdown(`${plan}\nAnother step`, { maxLines: 10 }),
      ).toBe(`${displayed}\n\n...`);
    },
  );

  it('closes a code block the preview cuts through, so the ellipsis stays outside it', () => {
    const plan = [
      '- Step',
      '  ```ts',
      '  const a = 1;',
      '  const b = 2;',
      '  ```',
      '',
      'Done.',
    ].join('\n');
    expect(buildCollapsedProposedPlanPreviewMarkdown(plan, { maxLines: 3 })).toBe(
      ['- Step', '  ```ts', '  const a = 1;', '  ```', '', '...'].join('\n'),
    );
  });
});
