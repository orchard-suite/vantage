import { describe, expect, test } from 'bun:test';
import { FRAME_STYLES } from './styles-frame.ts';

// The framed document has one grid row. The views list is positioned
// against its grid area, so it must sit in that row: a row past the end
// puts it below the frame, out of sight.
describe('framed views list', () => {
  test('sits in the frame\'s one grid row', () => {
    const rule = FRAME_STYLES.split('\n').find((line) => line.startsWith('.v-framed .v-side,'));
    expect(rule).toBeDefined();
    expect(rule).toContain('grid-row:1');
    expect(rule).toContain('grid-column:1');
  });
});
