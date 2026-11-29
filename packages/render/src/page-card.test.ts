import { describe, expect, test } from 'bun:test';
import { pageCard } from './page-card.ts';
import { THEMES } from './theme.ts';

describe('a page as a card shows it (VAN-3041)', () => {
  test('its first heading over the opening of its prose, with markup and escapes read', () => {
    const svg = pageCard('Guide', '<h1 data-anchor="g">Seam &amp; audit</h1><p>Where the <a class="v-ref">members</a> cross the line.</p>', THEMES.light);
    expect(svg).toContain('>Seam &amp; audit</text>');
    expect(svg).toContain('>Where the members cross the line.</text>');
  });

  test('a long page is cut at its last line with an ellipsis, and a page with no heading takes its title', () => {
    const words = Array.from({ length: 400 }, (_, i) => `word${i}`).join(' ');
    const svg = pageCard('Notes', `<p>${words}</p>`, THEMES.light);
    expect(svg).toContain('>Notes</text>');
    expect(svg).toContain('…</text>');
    expect(svg).not.toContain('word399');
  });
});
