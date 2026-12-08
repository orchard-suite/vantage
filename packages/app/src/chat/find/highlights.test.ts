// upstream: t3code apps/web/src/components/chat/threadFindHighlights.browser.test.tsx@6242f8283bcbffb3e0535547093687cd05c75127
/**
 * T3's tests of how find gathers its matches from the drawn rows. Its tests
 * that paint and scroll need a browser with layout, which these tests lack.
 */
import { describe, expect, test } from 'bun:test';
import { withDom } from '../../testing/dom.ts';
import { collectFindRuns, collectThreadFindRanges, findRunRange } from './highlights.ts';

withDom();

function row(html: string) {
  const container = document.createElement('div');
  container.innerHTML = `<div data-timeline-row-id="row"><div data-thread-find-text>${html}</div></div>`;
  return container;
}

describe('collectThreadFindRanges', () => {
  test('finds matches split across inline token spans, in order', () => {
    const container = row('<pre><code><span>con</span><span>st</span> a = <span>c</span>onst; const</code></pre>');
    const ranges = collectThreadFindRanges(container, 'const');
    expect(ranges.map((match) => [match.occurrence, match.range.toString()])).toEqual([
      [0, 'const'],
      [1, 'const'],
      [2, 'const'],
    ]);
  });

  test('highlights the matched text after a CRLF line break in a text node', () => {
    const container = row('<span class="whitespace-pre-wrap"></span>');
    // React sets text directly, so the CRLF reaches the DOM as two code units.
    container.querySelector('span')!.textContent = 'first\r\nneedle';
    expect(collectThreadFindRanges(container, 'needle').map((match) => match.range.toString())).toEqual(['needle']);
    expect(collectThreadFindRanges(container, 'first needle').map((match) => match.range.toString())).toEqual(['first\r\nneedle']);
  });

  test('names each match by its row, and counts only text marked for find', () => {
    const container = document.createElement('div');
    container.innerHTML = '<div data-timeline-row-id="a"><div data-thread-find-text>harbor harbor</div><button>harbor</button></div><div data-timeline-row-id="b"><div data-thread-find-text>Harbor</div></div>';
    expect(collectThreadFindRanges(container, 'harbor').map(({ rowId, occurrence }) => [rowId, occurrence])).toEqual([
      ['a', 0],
      ['a', 1],
      ['b', 0],
    ]);
  });
});

test('reads collapsed spaces as shown for file find and highlights the original text', () => {
  const container = document.createElement('div');
  container.innerHTML = '<p>The release  checklist <b> is</b>\n  ready.</p><p style="white-space: pre-wrap">a  b</p>';
  document.body.append(container);
  const runs = collectFindRuns(container, true);
  expect(runs.map((run) => run.text)).toEqual(['The release checklist is ready.', 'a  b']);
  expect(findRunRange(runs[0]!, 4, 26)?.toString()).toBe('release  checklist  is\n  ready');
  container.remove();
});
