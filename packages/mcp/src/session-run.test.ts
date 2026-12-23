import { expect, test } from 'bun:test';
import { sessionRun } from './session-run.ts';

const RUN = '3f0c9a52-1d7e-4b8a-9c11-2b6f8e4d0a71';

test("a session's run is its runtime's own session id when it has a usable one (VAN-3167)", () => {
  expect(sessionRun({ CLAUDE_CODE_SESSION_ID: RUN })).toBe(RUN);
  expect(sessionRun({ CLAUDE_CODE_SESSION_ID: 'a b' })).toBeUndefined();
  expect(sessionRun({})).toBeUndefined();
  // The run its first hook kept wins over the id the runtime names after a clear.
  expect(sessionRun({ VANTAGE_SESSION_RUN: 'first-session', CLAUDE_CODE_SESSION_ID: RUN })).toBe('first-session');
  expect(sessionRun({ VANTAGE_SESSION_RUN: ' ', CLAUDE_CODE_SESSION_ID: RUN })).toBe(RUN);
});
