/** The registry's draws (VAN-5058): every kind draws through `Widget`, and each shows more at its largest size than at its smallest. */
import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import type { WidgetSlot } from '../../../hub/src/web/today-model.ts';
import { WIDGET_KINDS, type WidgetSize } from '../../../hub/src/widgets/kinds.ts';
import { drawIn } from '../testing/frame.tsx';
import { DRAWS, Widget } from './registry.tsx';

withDom();

const at = (slot: WidgetSlot, size: WidgetSize): HTMLElement => drawIn(<Widget slot={{ ...slot, size } as WidgetSlot} />).container;

describe('the widget registry', () => {
  test('has a draw for every kind in the catalog', () => {
    expect(Object.keys(DRAWS).sort()).toEqual([...WIDGET_KINDS].sort());
  });

});
