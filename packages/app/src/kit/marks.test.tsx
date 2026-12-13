import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { drawIn, testFrame } from '../testing/frame.tsx';
import { Face, PersonFace, PersonLine, PersonRail } from './marks.tsx';

withDom();

const frame = { ...testFrame(), people: { 'ada@example.com': 'Ada Example', 'bo@example.com': 'Bo Sample' }, faces: { 'ada@example.com': '/people/photos/abc.jpg', 'Ada Example': '/people/photos/abc.jpg' } };

describe('a person face', () => {
  test('draws the photo the person keeps, by any form of their address or the name only they go by, in every face', () => {
    const { container } = drawIn(
      <>
        <PersonFace who="ada@example.com" />
        <PersonFace who="person:Ada@Example.com" size="sm" />
        <Face who="ada@example.com" />
        <PersonLine who="ada@example.com" />
        <PersonRail who="ada@example.com" />
        <PersonFace who="Ada Example" />
      </>,
      frame,
    );
    const photos = [...container.querySelectorAll('.avatar img')].map((i) => i.getAttribute('src'));
    expect(photos).toEqual(Array(6).fill('/people/photos/abc.jpg'));
    expect(container.querySelector('.avatar')?.getAttribute('aria-label')).toBe('Ada Example');
  });

  test('a person with no photo is drawn by initials', () => {
    const { container } = drawIn(<PersonFace who="bo@example.com" />, frame);
    expect(container.querySelector('.avatar img')).toBeNull();
    expect(container.querySelector('.avatar')?.textContent).toBe('BS');
  });
});
