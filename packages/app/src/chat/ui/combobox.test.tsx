// upstream: t3code apps/web/src/components/ui/combobox.test.tsx@7c6d78336c9655ac43953bbe0d82c0fa165269a2
import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { useComboboxFilter } from './combobox.tsx';

const DECOMPOSED_RESUME = 'Re\u0301sume\u0301';
const COMPOSED_CAFE = 'Caf\u00e9';

function matchingLabels(labels: readonly string[], query: string): string[] {
  const matches: string[] = [];
  function Probe() {
    const filter = useComboboxFilter();
    for (const label of labels) if (filter.contains({ label }, query, (item) => item.label)) matches.push(label);
    return null;
  }
  renderToStaticMarkup(<Probe />);
  return matches;
}

describe('useComboboxFilter', () => {
  test('matches accents written as a separate mark in the label or the query', () => {
    const labels = [DECOMPOSED_RESUME, COMPOSED_CAFE, 'Other'];
    expect(matchingLabels(labels, 'r\u00e9sum\u00e9')).toEqual([DECOMPOSED_RESUME]);
    expect(matchingLabels(labels, 'resume')).toEqual([DECOMPOSED_RESUME]);
    expect(matchingLabels(labels, 'cafe\u0301')).toEqual([COMPOSED_CAFE]);
    expect(matchingLabels(labels, 'oth')).toEqual(['Other']);
  });
});
