import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { loadModelFromFile } from '@vantage/model';
import { buildBundle } from './bundle.ts';
import { THEMES } from './theme.ts';

const harbor = join(import.meta.dir, '..', '..', '..', 'examples', 'harbor', 'harbor.vantage.yaml');

interface TestView {
  id: string;
  detail?: number;
  depths?: number[];
  edges: { id: string; pathIds?: string[] }[];
  paths?: { id: string; steps: { edgeId?: string; text?: string }[] }[];
}

test('the bundle gives the viewer all it lays out from: every relation view and node, the depths that change a view, and each path step on a drawn edge', () => {
  const { model } = loadModelFromFile(harbor);
  const bundle = buildBundle(model!, { embedFonts: false }) as { views: TestView[]; kit?: { views: { id: string }[]; nodes: { id: string }[] } };
  const view = (id: string): TestView => bundle.views.find((v) => v.id === id)!;
  expect(bundle.kit?.views.map((v) => v.id)).toEqual(model!.views.filter((v) => v.kind === 'relation').map((v) => v.id));
  expect(bundle.kit?.nodes.length).toBe(model!.nodes.size);
  expect([view('context').detail, view('context').depths, view('subscriptions').depths]).toEqual([0, [0, 1], undefined]);
  const access = view('access');
  expect(access.paths).toHaveLength(3);
  for (const p of access.paths!) for (const s of p.steps) expect(access.edges.find((e) => e.id === s.edgeId)?.pathIds).toContain(p.id);
  expect(view('legacy-redirect').paths![0]!.steps.every((s) => s.text !== undefined)).toBe(true);
});

/** WCAG relative luminance and contrast ratio for 6 digit hex colors. */
function luminance(hex: string): number {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number): number => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * ch((n >> 16) & 255) + 0.7152 * ch((n >> 8) & 255) + 0.0722 * ch(n & 255);
}
function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

test('every text color in both themes reads at WCAG AA on every surface it sits on', () => {
  const AA = 4.5;
  for (const theme of [THEMES.light, THEMES.dark]) {
    for (const [name, f] of Object.entries(theme.families)) {
      expect(contrast(f.text, f.fill), `${theme.name} ${name} text on fill`).toBeGreaterThanOrEqual(AA);
      expect(contrast(f.text, f.soft), `${theme.name} ${name} text on soft`).toBeGreaterThanOrEqual(AA);
    }
    for (const s of [...theme.containerFills, theme.lane, theme.laneAlt, theme.canvas, theme.labelHalo]) {
      for (const [role, ink] of [['ink', theme.ink], ['muted', theme.muted], ['title', theme.containerTitle]] as const) expect(contrast(ink, s), `${theme.name} ${role} on ${s}`).toBeGreaterThanOrEqual(AA);
    }
  }
});
