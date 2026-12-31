import { expect, test } from 'bun:test';
import { bodyHtml } from './decisions-page.ts';
import { ANSWER_MAX, headline } from './note-head.ts';

const board = (name: string) => (name === 'board.png' ? { href: '/f/1', show: 'image' as const } : name === 'plan.html' ? { href: '/f/2', show: 'page' as const } : undefined);
const of = (md: string, asks = false) => headline(bodyHtml('t', md, new Map(), board), asks);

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
  // An answer is there to be read, so its row holds more of it.
  expect(headline(`<p>${'word '.repeat(40)}end</p>`, false, ANSWER_MAX)).toEqual({ head: `${'word '.repeat(40)}end`, rest: '' });
  // A picture never stands in the row, and the opened note always draws it.
  const shown = of('Here is the board. ![The price board](board.png)');
  expect(shown.head).toBe('Here is the board.');
  expect(shown.rest).toContain('src="/f/1"');
  for (const [md, head] of [['![The price board](board.png)\n\nIt is live.', 'The price board'], ['![The plan](plan.html)', 'The plan'], ['It is up in store 12:\n\n![The board](board.png)', 'It is up in store 12:'], ['It shipped: ![the board](board.png), not the plan.', 'It shipped: the board, not the plan.'], ['Which board? ![The price board](board.png)', 'Which board?']] as const) {
    expect(of(md, md.startsWith('Which')).head).toBe(head);
    expect(of(md, md.startsWith('Which')).rest).toMatch(/src="\/f\/[12]"/);
  }
  // One long word, such as a link, is cut inside itself: the row never says "See…" alone.
  expect(of(`See https://example.com/${'a'.repeat(300)}`).head).toContain('https://example.com/aaa');
  // Markup in a note stays words.
  expect(of('Use `<b>` here').head).toBe('Use <code>&lt;b&gt;</code> here');
  expect(of('- a <i>\n- b').head).toBe('a &lt;i&gt;');
});
