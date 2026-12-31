import { expect, test } from 'bun:test';
import { bodyHtml } from './decisions-page.ts';
import { headline } from './note-head.ts';

const of = (md: string, asks = false) => headline(bodyHtml('t', md, new Map()), asks);

test('a headline says what a note is about, and the opened note loses none of its words', () => {
  // A first sentence, past an end that sits inside a tag or a link.
  expect(of('The cart drops the discount. It runs too early.\n\nMore.')).toEqual({ head: 'The cart drops the discount.', rest: '<p>It runs too early.</p><p>More.</p>' });
  expect(of('**One. Two** is a name. Then this.').head).toBe('One. Two is a name.');
  expect(of('Only this line')).toEqual({ head: 'Only this line', rest: '' });
  // A title of its own, and a first line that only introduces.
  expect(of('**What moved**\n\nThe cart did.')).toEqual({ head: 'What moved', rest: '<p>The cart did.</p>' });
  expect(of('# What moved\n\nThe cart did.').head).toBe('What moved');
  expect(of('Done:\n\n- The cart adds up. All of it\n- Tax too')).toEqual({ head: 'The cart adds up.', rest: '<p>All of it</p><ul>\n<li>Tax too</li>\n</ul>' });
  // A question is headed by what it asks, and its story stays whole.
  expect(of('The sale starts Monday. Do we ship before it?', true)).toEqual({ head: 'Do we ship before it?', rest: '<p>The sale starts Monday. Do we ship before it?</p>' });
  expect(of('Do we ship?', true)).toEqual({ head: 'Do we ship?', rest: '' });
  // A link leaves the row and stays in the note; words past two lines are cut there alone.
  const link = of('See [the plan](https://example.com/a). Then go.');
  expect(link.head).toBe('See the plan.');
  expect(link.rest).toContain('href="https://example.com/a"');
  const long = of(`${'word '.repeat(60)}end`);
  expect(long.head.length).toBeLessThan(152);
  expect(long.rest).toContain('end');
  // One long word, such as a link, is cut inside itself: the row never says "See…" alone.
  expect(of(`See https://example.com/${'a'.repeat(300)}`).head).toContain('https://example.com/aaa');
  // Markup in a note stays words.
  expect(of('Use `<b>` here').head).toBe('Use <code>&lt;b&gt;</code> here');
  expect(of('- a <i>\n- b').head).toBe('a &lt;i&gt;');
});
