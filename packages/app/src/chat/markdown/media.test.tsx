import { withDom } from '../../testing/dom.ts';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, render } from '@testing-library/react';
import { page } from '../testing/page.ts';
import { ChatMarkdown } from './chat-markdown.tsx';

withDom();

/** A stand-in that says at once that what it watches is in view, as a real one does for a row on screen. */
class InViewObserver {
  constructor(private readonly callback: IntersectionObserverCallback) {}
  observe(target: Element): void {
    this.callback([{ isIntersecting: true, target } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
  }
  disconnect(): void {}
  unobserve(): void {}
  takeRecords(): IntersectionObserverEntry[] {
    return [];
  }
}

/** A stand-in that never says so: the row is far down the page. */
class OutOfViewObserver extends InViewObserver {
  override observe(): void {}
}

const real = globalThis.IntersectionObserver;
const watchWith = (observer: typeof InViewObserver): void => void (globalThis.IntersectionObserver = observer as unknown as typeof IntersectionObserver);
beforeEach(() => watchWith(InViewObserver));
afterEach(() => void (globalThis.IntersectionObserver = real));

describe('a picture in an answer', () => {
  test('opens large among the answer\'s other pictures, one press at a time', async () => {
    const { container } = render(<ChatMarkdown text={'![The till](/files/till.png) and ![The door](/files/door.png)'} />);
    const pictures = container.querySelectorAll('img');
    expect(pictures).toHaveLength(2);
    await act(async () => void fireEvent.click(page().getByRole('button', { name: 'Expand The door' })));
    expect(page().getByRole('dialog').textContent).toContain('The door (2/2)');
    fireEvent.click(page().getByRole('button', { name: 'Next media' }));
    expect(page().getByRole('dialog').textContent).toContain('The till (1/2)');
  });

  test('inside a link follows the link, and opens nothing', () => {
    const { container } = render(<ChatMarkdown text="[![The till](/files/till.png)](/w/harbor)" />);
    expect(container.querySelector('img')?.getAttribute('role')).toBeNull();
  });

  test('the hub serves draws in place, and copies as the Markdown its author wrote', () => {
    const { container } = render(<ChatMarkdown text={'See ![The till](/files/till.png "Front counter") here.'} />);
    const picture = container.querySelector('img')!;
    expect(picture.getAttribute('src')).toBe('/files/till.png');
    expect(picture.getAttribute('alt')).toBe('The till');
    expect(picture.getAttribute('loading')).toBe('lazy');
    expect(picture.getAttribute('data-markdown-copy')).toBe('![The till](/files/till.png "Front counter")');
    expect(container.querySelector('[role="status"]')).toBeNull();
  });

  test('alone on its line holds a frame until it has loaded', () => {
    const { container } = render(<ChatMarkdown text="![The till](/files/till.png)" />);
    const frame = page().getByRole('status', { name: 'Loading image' });
    expect(frame.getAttribute('data-markdown-copy')).toBe('![The till](/files/till.png)');
    const loading = container.querySelector('img')!;
    expect(loading.className).toContain('invisible');

    fireEvent.load(loading);
    expect(container.querySelector('[role="status"]')).toBeNull();
    const shown = container.querySelector('img')!;
    expect(shown.className).not.toContain('invisible');
    expect(shown.getAttribute('src')).toBe('/files/till.png');
    // A loaded picture can be dragged out of the conversation into another app.
    expect(shown.getAttribute('draggable')).toBeNull();
  });

  test('that fails says so, in its frame or on its line', () => {
    const alone = render(<ChatMarkdown text="![The till](/files/gone.png)" />);
    fireEvent.error(alone.container.querySelector('img')!);
    expect(page().getByRole('alert').textContent).toBe('Image unavailable · The till');
    expect(alone.container.querySelector('img')).toBeNull();
    alone.unmount();

    const inline = render(<ChatMarkdown text="The till: ![The till](/files/gone.png)" />);
    fireEvent.error(inline.container.querySelector('img')!);
    expect(inline.container.querySelector('img')).toBeNull();
    expect(inline.container.textContent).toContain('Image unavailable · The till');
    expect(inline.container.querySelector('[data-markdown-copy]')?.getAttribute('data-markdown-copy')).toBe('![The till](/files/gone.png)');
  });

  test('carried in its own address draws', () => {
    const { container } = render(<ChatMarkdown text="Dot: ![Dot](data:image/png;base64,iVBORw0KGgo=)" />);
    expect(container.querySelector('img')?.getAttribute('src')).toBe('data:image/png;base64,iVBORw0KGgo=');
  });

  test('on another site is never loaded: it is a link there', () => {
    const { container } = render(<ChatMarkdown text="![A cat](https://quay.example/cat.jpg)" />);
    expect(container.querySelector('img')).toBeNull();
    const link = page().getByRole('link', { name: 'A cat' });
    expect(link.getAttribute('href')).toBe('https://quay.example/cat.jpg');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('data-markdown-copy')).toBe('![A cat](https://quay.example/cat.jpg)');
  });

  test('on another site inside a link is that link, not a link in a link', () => {
    const { container } = render(<ChatMarkdown text="[![A cat](https://quay.example/cat.jpg)](https://quay.example/cats)" />);
    expect(container.querySelectorAll('a').length).toBe(1);
    expect(page().getByRole('link', { name: 'A cat' }).getAttribute('href')).toBe('https://quay.example/cats');
  });

  test('at an address the page cannot load says so, and loads nothing', () => {
    for (const address of ['javascript:alert(1)', 'data:text/html,hello', 'till.png', 'file:///home/ada/till.png']) {
      const { container, unmount } = render(<ChatMarkdown text={`Look: ![The till](${address})`} />);
      expect(container.querySelector('img, video, audio')).toBeNull();
      expect(container.textContent).toContain('Image unavailable · The till');
      unmount();
    }
  });
});

describe('a video in an answer', () => {
  test('the hub serves plays in place with the browser controls', () => {
    const { container } = render(<ChatMarkdown text="![The walk through](/files/walk.mp4)" />);
    const video = container.querySelector('video')!;
    expect(video.getAttribute('src')).toBe('/files/walk.mp4');
    expect(video.hasAttribute('controls')).toBe(true);
    expect(video.getAttribute('preload')).toBe('metadata');
    expect(video.getAttribute('aria-label')).toBe('The walk through');
    expect(video.closest('[data-markdown-copy]')?.getAttribute('data-markdown-copy')).toBe('![The walk through](/files/walk.mp4)');
    expect(container.querySelector('img')).toBeNull();
  });

  test('far down the page asks for nothing until it comes near', () => {
    watchWith(OutOfViewObserver);
    const { container } = render(<ChatMarkdown text="![The walk through](/files/walk.mp4)" />);
    expect(container.querySelector('video')?.getAttribute('preload')).toBe('none');
  });

  test('that fails says so, and Retry asks again', () => {
    const { container } = render(<ChatMarkdown text="![The walk through](/files/walk.mp4)" />);
    fireEvent.error(container.querySelector('video')!);
    expect(container.querySelector('video')).toBeNull();
    expect(page().getByRole('alert').textContent).toContain('Video unavailable · The walk through');
    expect(page().getByRole('link', { name: 'Open in browser' }).getAttribute('href')).toBe('/files/walk.mp4');

    fireEvent.click(page().getByRole('button', { name: 'Retry video' }));
    expect(container.querySelector('video')?.getAttribute('src')).toBe('/files/walk.mp4');
    expect(page().queryByRole('alert')).toBeNull();
  });

  test('on another site is a link there', () => {
    const { container } = render(<ChatMarkdown text="![The walk through](https://quay.example/walk.mp4)" />);
    expect(container.querySelector('video')).toBeNull();
    const link = container.querySelector('a')!;
    expect(link.getAttribute('href')).toBe('https://quay.example/walk.mp4');
    expect(link.textContent).toBe('The walk through');
  });
});

describe('a sound in an answer', () => {
  /** The test DOM plays nothing, so a test stands in for the player's own play and pause. */
  const playable = (audio: HTMLAudioElement): { paused: boolean } => {
    const state = { paused: true };
    Object.defineProperty(audio, 'paused', { get: () => state.paused });
    Object.defineProperty(audio, 'duration', { get: () => 75, configurable: true });
    audio.play = async () => {
      state.paused = false;
      fireEvent.play(audio);
    };
    audio.pause = () => {
      state.paused = true;
      fireEvent.pause(audio);
    };
    return state;
  };

  test('the hub serves is a small player: its name, its length, and play and pause', async () => {
    const { container } = render(<ChatMarkdown text="Listen: ![The stand-up](/files/stand%20up.m4a)" />);
    const audio = container.querySelector('audio')!;
    expect(audio.getAttribute('src')).toBe('/files/stand%20up.m4a');
    expect(audio.closest('[data-markdown-copy]')?.getAttribute('data-markdown-copy')).toBe('![The stand-up](/files/stand%20up.m4a)');
    expect(page().getByRole('button', { name: 'Loading stand up.m4a' }).hasAttribute('disabled')).toBe(true);

    playable(audio);
    fireEvent.loadedMetadata(audio);
    expect(container.textContent).toContain('1:15');
    await act(async () => void fireEvent.click(page().getByRole('button', { name: 'Play stand up.m4a' })));
    Object.defineProperty(audio, 'currentTime', { get: () => 5, configurable: true });
    fireEvent.timeUpdate(audio);
    expect(container.textContent).toContain('0:05 / 1:15');
    await act(async () => void fireEvent.click(page().getByRole('button', { name: 'Pause stand up.m4a' })));
    expect(page().getByRole('button', { name: 'Play stand up.m4a' })).toBeTruthy();
  });

  test('far down the page asks for nothing until it comes near', () => {
    watchWith(OutOfViewObserver);
    const { container } = render(<ChatMarkdown text="Listen: ![The stand-up](/files/stand-up.mp3)" />);
    expect(container.querySelector('audio')).toBeNull();
    expect(container.textContent).toContain('stand-up.mp3');
  });

  test('plays with an unknown length after its metadata, and shows the total once it is known', async () => {
    const { container } = render(<ChatMarkdown text="Listen: ![A recording](/files/recording.ogg)" />);
    const audio = container.querySelector('audio')!;
    playable(audio);
    let length = Infinity;
    Object.defineProperty(audio, 'duration', { get: () => length });
    expect(page().getByRole('button', { name: 'Loading recording.ogg' }).hasAttribute('disabled')).toBe(true);
    fireEvent.loadedMetadata(audio);
    expect(page().getByRole('button', { name: 'Play recording.ogg' }).hasAttribute('disabled')).toBe(false);
    expect(container.textContent).toContain('0:00');
    expect(container.textContent).not.toContain('/');
    await act(async () => void fireEvent.click(page().getByRole('button', { name: 'Play recording.ogg' })));
    Object.defineProperty(audio, 'currentTime', { get: () => 3, configurable: true });
    fireEvent.timeUpdate(audio);
    expect(container.textContent).toContain('0:03');
    const progress = container.querySelector<HTMLElement>('span[aria-hidden]')!;
    expect(progress.style.width).toBe('0%');
    length = 10;
    fireEvent.durationChange(audio);
    expect(container.textContent).toContain('0:03 / 0:10');
    expect(progress.style.width).toBe('30%');
    length = NaN;
    fireEvent.durationChange(audio);
    expect(container.textContent).not.toContain('/');
    expect(progress.style.width).toBe('0%');
    expect(page().getByRole('button', { name: 'Pause recording.ogg' }).hasAttribute('disabled')).toBe(false);
  });

  test('that fails says so, and a press asks again', () => {
    const { container } = render(<ChatMarkdown text="Listen: ![The stand-up](/files/stand-up.mp3)" />);
    fireEvent.error(container.querySelector('audio')!);
    expect(container.querySelector('audio')).toBeNull();
    expect(container.textContent).toContain('Unavailable');

    fireEvent.click(page().getByRole('button', { name: 'Audio unavailable. Retry stand-up.mp3' }));
    expect(container.querySelector('audio')?.getAttribute('src')).toBe('/files/stand-up.mp3');
  });

  test('at an address the page cannot load says so', () => {
    const { container } = render(<ChatMarkdown text="Listen: ![The stand-up](stand-up.mp3)" />);
    expect(container.querySelector('audio')).toBeNull();
    expect(container.textContent).toContain('Audio unavailable · The stand-up');
  });
});
