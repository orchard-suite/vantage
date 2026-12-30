import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import { AgentFace, agentLetters } from './marks.tsx';

test('an agent whose program has a logo wears it, whatever its program word is followed by, and the rest wear letters', () => {
  for (const label of ['Graft', 'graft builder', 'graft/planner']) {
    const drawn = renderToStaticMarkup(<AgentFace label={label} live size="lg" />);
    expect(drawn).toContain('src="/assets/brand/graft-mark.svg"');
    expect(drawn).toContain('class="ag-face mark lg live"');
    expect(drawn).toContain(`aria-label="${label}"`);
  }
  expect(renderToStaticMarkup(<AgentFace label="grafting table" />)).toContain('>gr<');
  expect(agentLetters('vantage on a laptop')).toBe('va');
});
