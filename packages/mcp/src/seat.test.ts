/** Where a session sits: its machine, and the T3 Code thread or Claude Code session the listener resumes. */
import { expect, test } from 'bun:test';
import { machineName, seatOf } from './seat.ts';

const inApp = () => ['sh', 'claude', 'T3 Code'];
const inShell = () => ['sh', '/usr/local/bin/claude', 'zsh', 'claude', 'T3 Code'];

test('a session seat names its machine and app, and a session started from an agent’s shell is not the thread it inherited', () => {
  // names the machine, and a T3 Code thread or a Claude Code session
  {
    expect(machineName('Laptop-1.local')).toBe('laptop-1');
    expect(seatOf({ CLAUDE_CODE_SESSION_ID: '6a5d93a4-b1c8-4652-82d8-7245df752d53', T3CODE_THREAD_ID: 'mcp:thread-1' }, '/work/shop', 'laptop-1', inApp)).toEqual({ machine: 'laptop-1', app: 't3', session: '6a5d93a4-b1c8-4652-82d8-7245df752d53', thread: 'mcp:thread-1', dir: '/work/shop' });
    expect(seatOf({ CLAUDE_CODE_SESSION_ID: '6a5d93a4-b1c8-4652-82d8-7245df752d53' }, '/work/shop', 'laptop-1', inApp)).toMatchObject({ app: 'claude', session: '6a5d93a4-b1c8-4652-82d8-7245df752d53' });
    expect(seatOf({}, '/work/shop', 'laptop-1', inApp)).toEqual({ machine: 'laptop-1', dir: '/work/shop' });
  }
  // a session an agent started from its own shell is a terminal session, not the thread it inherited
  {
    const env = { CLAUDE_CODE_SESSION_ID: 'fb9a4e44-a761-44f3-a3ff-d210dd5a8141', T3CODE_THREAD_ID: 'mcp:thread-1' };
    expect(seatOf(env, '/work/shop', 'laptop-1', inShell)).toEqual({ machine: 'laptop-1', app: 'claude', session: 'fb9a4e44-a761-44f3-a3ff-d210dd5a8141', dir: '/work/shop' });
  }
});

