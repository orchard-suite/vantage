import { expect, test } from 'bun:test';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { drawioModel, renderDrawio } from './drawio.ts';
import { icons, keyedLayout, keyLinks, layoutsOf } from './fixture.test-helper.ts';

interface Cell { readonly id: string; readonly value?: string; readonly style?: string; readonly parent?: string }
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '', isArray: (name) => name === 'mxCell' || name === 'diagram' || name === 'mxPoint' });
const cellsOf = (model: string): Cell[] => (parser.parse(model) as { mxGraphModel: { root: { mxCell: Cell[] } } }).mxGraphModel.root.mxCell;

test('a draw.io file opens with its icons drawn in a color, never currentColor, which draw.io cannot paint', () => {
  const [layout] = layoutsOf('shop', ['requests']);
  expect(XMLValidator.validate(renderDrawio([layout!], { icons }))).toBe(true);
  const withIcon = layout!.boxes.find((b) => b.icon && !b.iconOnly)!;
  const icon = cellsOf(drawioModel(layout!, { icons })).find((c) => c.id === `i-${withIcon.id}`);
  expect(icon?.parent).toBe(`n-${withIcon.id}`);
  expect(icon?.style).toContain('image=data:image/svg+xml,');
  expect(icon?.style).not.toContain('currentColor');
});

test('a key in a box that resolves links to its thing in the label; one that does not stays plain (VAN-0005)', () => {
  const label = cellsOf(drawioModel(keyedLayout(), { keys: keyLinks })).find((c) => c.id.startsWith('n-'))!.value!;
  expect(label).toContain('Cache <a href="https://hub.example.com/w/shop/work/SW-12">SW-12</a>');
  expect(drawioModel(keyedLayout())).not.toContain('<a href');
});
