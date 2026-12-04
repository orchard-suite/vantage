import { describe, expect, test } from 'bun:test';
import { renderDoc } from './doc.ts';
import { hasRestricted, withoutRestricted } from './doc-restricted.ts';

const PAGE = '# Week 49\n\nShipped the board filter.\n\n::: restricted\nThe raise is **4 percent**.\n\n- told to nobody\n:::\n\nNext: the plan.\n';

describe('a restricted block', () => {
  test('a page draws it as a marked block, with Markdown inside', () => {
    const html = renderDoc('week', PAGE).html;
    expect(html).toContain('<section class="v-restricted" aria-label="Restricted"><p class="v-restricted-tag">Restricted</p><p>The raise is <strong>4 percent</strong>.</p>');
    expect(html).toContain('<li>told to nobody</li>\n</ul>\n</section><p>Next: the plan.</p>');
    expect(html).not.toContain(':::');
  });

  test('an open copy leaves the block out and keeps the rest as written', () => {
    expect(withoutRestricted(PAGE)).toBe('# Week 49\n\nShipped the board filter.\n\nNext: the plan.\n');
    expect(hasRestricted(PAGE)).toBe(true);
    expect(hasRestricted('# Plain\n\n\n\nThree blank lines stay.\n')).toBe(false);
  });

  test('a block nobody closed runs to the end, and a marker shown in code is not a block', () => {
    expect(withoutRestricted('Open.\n\n::: restricted\nPay.\n\nMore pay.\n')).toBe('Open.\n');
    expect(renderDoc('w', 'Open.\n\n::: restricted\nPay.\n').html).toContain('<p>Pay.</p>\n</section>');
    const shown = 'How to mark:\n\n```\n::: restricted\nwords\n:::\n```\n';
    expect(withoutRestricted(shown)).toBe(shown);
    expect(renderDoc('w', shown).html).not.toContain('v-restricted');
    expect(withoutRestricted('::: restricted\n```\n:::\n```\nstill in\n:::\nOut.\n')).toBe('Out.\n');
  });
});
