import { describe, expect, test } from 'bun:test';
import { planCount, reasonHtml, whyOf } from './approval-why.ts';
import { reasonPartsOf } from '../catalog/reason-parts.ts';

const plan = (lines: number): string => ['The whole plan:', '', '```', ...Array.from({ length: lines }, (_, i) => `  \x1b[32m+\x1b[0m line ${i}`), '\x1b[1mPlan:\x1b[0m 3 to add, 1 to change, 0 to destroy.', '```'].join('\n');

describe('why an approval was asked', () => {
  test('reads the counts off a colored plan', () => {
    expect(planCount(plan(2))).toEqual({ import: 0, add: 3, change: 1, destroy: 0 });
    expect(planCount('Plan: 2 to import, 0 to add, 0 to change, 1 to destroy.')).toEqual({ import: 2, add: 0, change: 0, destroy: 1 });
    expect(planCount('Just a reason.')).toBeUndefined();
  });

  test('a long plan leads with its counts and folds the rest', () => {
    const html = reasonHtml('t', plan(40));
    expect(html).toMatch(/^<p class="ap-plan"[^>]*><span class="ap-n add"><b>3<\/b> to add<\/span><span class="ap-n move"><b>1<\/b> to change<\/span><span class="ap-n"><b>0<\/b> to destroy<\/span><\/p><details class="ap-fold">/);
    expect(html).toContain('Show the whole plan');
    expect(html).not.toContain('\x1b');
  });

  test('a short reason shows whole, with no counts when it holds no plan', () => {
    const html = reasonHtml('t', 'Rotate the key.');
    expect(html).toBe('<div class="ap-body"><p>Rotate the key.</p>\n</div>');
  });
});

describe('why an approval was asked, part by part', () => {
  const planned = { items: [{ act: 'add' as const, kind: 'azurerm_key_vault', name: 'shop', parts: [{ name: 'sku', how: 'added' as const }] }, { act: 'remove' as const, kind: 'azurerm_key_vault', name: 'old' }, { act: 'replace' as const, name: 'disk', parts: [{ name: 'size', how: 'replaces' as const }] }] };

  test('gives each input as a fact and draws the plan riskiest first, the raw plan folded', () => {
    const why = whyOf('t', { reason: 'ignored', parts: [{ title: 'Environment', value: 'prod' }, { title: 'Planned', planned }, { title: 'The whole plan', text: Array.from({ length: 40 }, (_, i) => `  \x1b[32m+\x1b[0m line ${i}`).join('\n') }, 'Allowed origins adds: https://a.example.org'] });
    expect(why.facts).toEqual([['Environment', 'prod']]);
    const html = why.html!;
    expect(html).toContain('<p class="ap-say">Removes <b class="ap-t-gone">1</b>, replaces <b class="ap-t-move">1</b>, and adds <b class="ap-t-add">1</b>.</p>');
    const order = ['− remove', '± replace', '+ add'].map((s) => html.indexOf(s));
    expect(order.every((at, i) => at > 0 && (i === 0 || at > order[i - 1]!))).toBe(true);
    expect(html).toContain('<li class="gone">size <small>forces replacement</small></li>');
    expect(html).toContain('<span>Show the whole plan</span><small>40 lines</small>');
    expect(html).toContain('<p class="ap-line">Allowed origins adds: https://a.example.org</p>');
    expect(html).not.toContain('ignored');
    expect(html).not.toContain('\x1b');
  });

  test('lists each kind of change in its own group, its first 10 open, with a count by type', () => {
    const many = { items: [...Array.from({ length: 30 }, (_, i) => ({ act: 'remove' as const, kind: i < 20 ? 'dns' : 'app', name: `r${i}` })), { act: 'add' as const, kind: 'role', name: 'reader' }] };
    const html = whyOf('t', { parts: [{ title: 'Planned', planned: many }] }).html!;
    const [removes, adds] = html.split('<section class="ap-group" aria-label="Adds 1">');
    const [open, folded] = removes!.split('<details');
    expect(open).toContain('<p class="ap-kinds"><span>dns <b>20</b></span><span>app <b>10</b></span></p>');
    expect(open!.match(/class="ap-thing"/g)).toHaveLength(10);
    expect(folded!.match(/class="ap-thing"/g)).toHaveLength(20);
    expect(folded).toContain('Show the other 20');
    // The one add shows open, however many removals come first.
    expect(adds).toContain('<li class="ap-thing"><b>reader</b><small>role</small></li>');
    expect(adds).not.toContain('ap-kinds');
  });

  test('a short value shows open under its title, and a plan that changes nothing says so', () => {
    const html = whyOf('t', { parts: [{ title: 'Script', text: 'a\nb' }, { title: 'Planned', planned: { items: [] } }] }).html!;
    expect(html).toStartWith('<p class="ap-block-t">Script</p><div class="ap-body">');
    expect(html).toEndWith('<p class="ap-say">It changes nothing.</p>');
  });

  test('a record with only a Markdown reason reads as before', () => {
    expect(whyOf('t', { reason: 'Rotate the key.' })).toEqual({ facts: [], html: reasonHtml('t', 'Rotate the key.') });
    expect(whyOf('t', {})).toEqual({ facts: [], html: null });
  });

  test('reads the parts a record carries, and none that are not in their shape', () => {
    expect(reasonPartsOf([{ title: 'Environment', value: 'prod' }, 'a line', { title: 'Planned', planned }])).toHaveLength(3);
    expect(reasonPartsOf([{ title: 'Planned', planned: { items: [{ act: 'explode', name: 'x' }] } }])).toBeUndefined();
    expect(reasonPartsOf('text')).toBeUndefined();
    expect(reasonPartsOf([])).toBeUndefined();
  });
});
