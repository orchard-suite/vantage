import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { normalAddress } from '../../../hub/src/auth/address.ts';
import { drawIn, testFrame } from '../testing/frame.tsx';
import { Face, PersonFace, PersonLine, PersonRail } from './marks.tsx';

withDom();

const ada = normalAddress('ada@example.com')!;
const frame = { ...testFrame(), people: { 'ada@example.com': 'Ada Example', 'bo@example.com': 'Bo Sample' }, faces: { 'ada@example.com': '/people/photos/abc.jpg' }, accounts: { 'u-ada': 'ada@example.com' } };

describe('a person face', () => {
  test('draws the photo the person keeps, by their address or their id, in every face', () => {
    const { container } = drawIn(
      <>
        <PersonFace who={ada} />
        <PersonFace who={{ id: 'u-ada', name: 'whatever the page said' }} size="sm" />
        <Face who={ada} />
        <PersonLine who={ada} />
        <PersonRail who={ada} />
      </>,
      frame,
    );
    const photos = [...container.querySelectorAll('.avatar img')].map((i) => i.getAttribute('src'));
    expect(photos).toEqual(Array(5).fill('/people/photos/abc.jpg'));
    expect([...container.querySelectorAll('.avatar[aria-label]')].map((a) => a.getAttribute('aria-label'))).toEqual(['Ada Example', 'Ada Example', 'Ada Example', 'Ada Example']);
  });

  test('a person with no photo, or words that name no one, are drawn by initials', () => {
    const { container } = drawIn(
      <>
        <PersonFace who={normalAddress('bo@example.com')!} />
        <PersonFace who={{ name: 'Ada Example' }} />
      </>,
      frame,
    );
    expect(container.querySelector('.avatar img')).toBeNull();
    expect([...container.querySelectorAll('.avatar')].map((a) => a.textContent)).toEqual(['BS', 'AE']);
  });
});
