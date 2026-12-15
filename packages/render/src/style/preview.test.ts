import { expect, test } from 'bun:test';
import { loadModelFromText } from '@vantage/model';
import { MapAssetSource } from '../hrefs.ts';
import { previewStyle } from './preview.ts';


test('a draft whose ink does not read says so, and a face that crowds a slide names the slide that would overflow', () => {
  const draft = loadModelFromText('title: Pale\nstyle:\n  colors: { canvas: "#ffffff", ink: "#bbbbbb", muted: "#444444", accent: "#d1461f" }\n').model!;
  const deck = loadModelFromText('title: D\nviews:\n  - id: d\n    kind: deck\n    title: D\n    style: brand/pale\n    text: "## Big\\n\\nlayout: statement\\n\\n' + 'Every word here is long enough to fill the slide. '.repeat(20) + '"\n').model!;
  const p = previewStyle('brand/pale', { model: draft, assets: new MapAssetSource({}) }, undefined, [{ address: 'team/d', model: deck, resources: {} }]);
  expect(p.contrast.find((c) => c.name === 'ink on canvas')).toMatchObject({ ok: false, needs: 4.5 });
  expect(p.problems.join(' ')).toContain('colors.ink reads at');
  expect(p.decks[0]!.problems.join(' ')).toContain('slide big (statement): the statement does not fit');
});
