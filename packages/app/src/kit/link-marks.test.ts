import { withDom } from '../testing/dom.ts';
import { expect, test } from 'bun:test';
import { cutWords, keepLinksMarked, validHref } from './link-marks.ts';

withDom();

const HUB = 'https://hub.example';

test('a link to this hub opens in place by its path, and one that leaves says so', async () => {
  const root = document.createElement('div');
  document.body.append(root);
  const stop = keepLinksMarked(root, HUB);
  root.innerHTML = [`${HUB}/w/shop/work/BCN-10?tab=log`, `${HUB}/w/shop/decisions/BCN-2001`, 'https://oats.example/x', 'mailto:ada@example.com'].map((href) => `<p><a class="v-link" href="${href}" target="_blank" rel="noopener noreferrer">The <b>shelf</b> plan</a></p>`).join('');
  await new Promise((done) => setTimeout(done, 0));
  stop();
  const [work, record, away, mail] = [...root.querySelectorAll('a')];
  expect([work!.getAttribute('href'), work!.target, work!.querySelector('.lm-o')]).toEqual(['/w/shop/work/BCN-10?tab=log', '', null]);
  expect(record!.getAttribute('href')).toBe('/w/shop/decisions/BCN-2001');
  expect([away!.target, away!.dataset['away'], away!.querySelector('img')!.getAttribute('src'), away!.querySelectorAll('.lm-o').length]).toEqual(['_blank', 'oats.example', '/api/sites/oats.example/icon', 1]);
  expect(mail!.innerHTML).toBe('The <b>shelf</b> plan');
  for (const a of [work, record, away]) expect(a!.textContent).toBe('The shelf plan');
  root.remove();
});

test('words cut for their marks come back whole', () => {
  for (const text of ['One', 'Two words', ' spaced  out ', `https://oats.example/${'a'.repeat(60)}`, '\u{1F331}'.repeat(30), `${'a'.repeat(30)} end`]) expect(cutWords(text).join('')).toBe(text);
});

test('a script kept as an address becomes a link a person can press', () => {
  for (const href of ['/w/shop/decisions/BCN-2001', '#rt-breaks', '?view=ties', 'https://catalog.example/service/till']) expect(validHref(href)).toBe(href);
  for (const href of ['javascript:alert(1)', 'JavaScript:alert(1)', ' javascript:alert(1)', 'java\nscript:alert(1)', 'data:text/html,x']) expect(validHref(href)).toBeUndefined();
});
