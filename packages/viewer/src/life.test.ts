import { expect, test } from 'bun:test';
import { alive, atEnd, end } from './life.ts';

test('ending the viewer takes down every listener and runs every stop once, and leaves the next life alone', () => {
  // ending it takes down every listener and runs every stop once, newest first
  {
    // A fresh life under this file's globals: an earlier file in the process may have loaded the module under a test browser's.
    end();
    const target = new EventTarget();
    const heard: string[] = [];
    target.addEventListener('ping', () => heard.push('ping'), { signal: alive() });
    const ran: string[] = [];
    atEnd(() => ran.push('stream'));
    atEnd(() => ran.push('timer'));
    target.dispatchEvent(new Event('ping'));
    end();
    target.dispatchEvent(new Event('ping'));
    expect(heard).toEqual(['ping']);
    expect(ran).toEqual(['timer', 'stream']);
    end();
    expect(ran).toEqual(['timer', 'stream']);
  }
  // the next mount starts a new life that the last end does not touch
  {
    const first = alive();
    end();
    const second = alive();
    expect(first.aborted).toBe(true);
    expect(second.aborted).toBe(false);
    const target = new EventTarget();
    let n = 0;
    target.addEventListener('ping', () => n++, { signal: second });
    target.dispatchEvent(new Event('ping'));
    expect(n).toBe(1);
    end();
  }
});

