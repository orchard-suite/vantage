import { expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import type { AgentShown } from '../../../hub/src/auth/agent-shown.ts';
import { setPeople } from '../lib/people.ts';
import { AgentLine, AgentMark } from './marks.tsx';

test("a mark never passes an agent off as its person, a job as someone's work, or an unknown agent as Claude", () => {
  setPeople({}, 'full', {}, {}, 'u1');
  const mine: AgentShown = { label: 'shop on laptop-1', person: { id: 'u1', name: 'Ada Example' }, ai: 'claude', place: { on: 'computer', text: 'laptop-1, in T3 Code' } };
  const words = (a: AgentShown): string => renderToStaticMarkup(<AgentLine a={a} />).replace(/<[^>]+>/g, '|');
  expect(words(mine)).toContain('|Claude, for you|');
  expect(words({ ...mine, person: { id: 'u2', name: 'Bob Example' }, ai: 'openai' })).toContain('|Codex, for Bob Example|');
  expect(renderToStaticMarkup(<AgentMark a={mine} />)).toContain('ai-claude');
  const { ai: _, ...unknown } = mine;
  expect(words(unknown)).toContain('|An agent, for you|');
  expect(renderToStaticMarkup(<AgentMark a={unknown} />)).not.toContain('ai-logo');
  const job = renderToStaticMarkup(<AgentLine a={{ label: 'planner', job: 'Close shipped', ai: 'claude', place: { on: 'server', text: 'Graft sandbox' } }} />);
  expect(job).toContain('graft-mark.svg');
  expect(job).not.toContain('avatar');
  expect(job).toContain('Close shipped');
});
