import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { GoalTreeData } from '@vantage/layout';
import { pngSize } from '@vantage/render';
import { render } from './core.ts';

const dir = join(import.meta.dir, '..', '..', '..', 'examples', 'goals');
const file = join(dir, 'goals.vantage.yaml');
const goals = JSON.parse(readFileSync(join(dir, 'goals.json'), 'utf8')) as GoalTreeData;

test('a goals view draws the goals it is given, as an SVG and as a PNG of the same size', () => {
  const svg = render({ file, view: 'goals', format: 'svg', goals });
  expect(svg.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  expect(svg.result!.svg).toContain('data-id="BCN-50"');
  const png = render({ file, view: 'goals', format: 'png', goals, scale: 1 });
  expect(pngSize(png.result!.png!)).toEqual({ width: svg.result!.layout.width, height: svg.result!.layout.height });
});

test('a goals view with no goals says where they come from', () => {
  const r = render({ file, view: 'goals', format: 'svg' });
  expect(r.result).toBeUndefined();
  expect(r.diagnostics.map((d) => d.code)).toContain('goals-items');
});
