// upstream: t3code apps/web/src/components/chat/MessagesTimeline.browser.test.tsx@81067ae2c3be73c6986eb40c315527df1d700d67
import { withDom } from '../../testing/dom.ts';
import { afterEach, describe, expect, mock, test } from 'bun:test';
import { cleanup, fireEvent, render } from '@testing-library/react';
import { attachmentPath } from '../../../../hub/src/sprout/contract.ts';
import { ImageExpandContext, type ExpandedImagePreview } from '../media/expanded-image.ts';
import { ViewedImagesTimelineRow } from './viewed-images-row.tsx';

withDom();
afterEach(cleanup);

describe('the pictures a group of steps looked at', () => {
  test('opens a viewed picture large among the others', () => {
    const onImageExpand = mock((_preview: ExpandedImagePreview) => undefined);
    const images = ['a'.repeat(64) + '.png', 'b'.repeat(64) + '.png', 'c'.repeat(64) + '.png'];
    const view = render(
      <ImageExpandContext value={onImageExpand}>
        <ViewedImagesTimelineRow row={{ kind: 'viewed-images', id: 'viewed', at: '2026-11-04T12:00:00.000Z', images }} conversationId="c1" />
      </ImageExpandContext>,
    );
    fireEvent.click(view.getByRole('button', { name: 'Preview Picture 2' }));
    expect(onImageExpand).toHaveBeenCalledTimes(1);
    const preview = onImageExpand.mock.calls[0]?.[0];
    expect(preview?.index).toBe(1);
    expect(preview?.images.map(({ name, src }) => [name, src])).toEqual(images.map((id, index) => [`Picture ${index + 1}`, attachmentPath('c1', id)]));
  });
});
