import { describe, expect, test } from 'bun:test';
import { markupText } from './markup-text.ts';

describe("a page's markup as words", () => {
  test('keeps each block on a line of its own, marks buttons and boxes, and drops pictures', () => {
    const html = '<div><h2>Cache life</h2><p>How long should a price <b>live</b>?</p><svg><path d="M0 0"/></svg><button class="btn"><svg></svg><span>Explain</span></button><button aria-label="Close"></button><textarea placeholder="Your answer"></textarea><input type="hidden" value="x"/><table><tr><td>A day</td><td>Fresh &amp; costly</td></tr></table><p><span>bob</span><span>asked</span>, <a>SW-1</a>today</p></div>';
    expect(markupText(html)).toBe(['Cache life', 'How long should a price live?', '[Explain]', '[Close]', '(box: Your answer)', 'A day | Fresh & costly |', 'bob asked, SW-1 today'].join('\n'));
  });

  test('a shut fold shows its heading alone, a named part leads with its name, and a change reads as one', () => {
    const html = '<details><summary><b>Activity</b><span>5</span></summary><p>bob moved it</p></details><details><summary><svg></svg></summary><p>More</p></details><details open=""><summary>Plan</summary><dl><dt>State</dt><dd><s>open</s><span>doing</span></dd></dl></details><nav aria-label="Inbox"><a>Needs you<span>1</span></a><a>Updates<span>2</span></a></nav><span class="face"><span aria-hidden="true">BO</span></span>';
    expect(markupText(html)).toBe(['Activity 5 (folded shut)', 'Plan', 'State: open (crossed out), now doing', 'Inbox:', 'Needs you 1 · Updates 2'].join('\n'));
  });
});
