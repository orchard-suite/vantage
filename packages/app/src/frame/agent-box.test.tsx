import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { drawIn } from '../testing/frame.tsx';
import { AgentBox } from './agent-box.tsx';

withDom();

describe('connect an agent', () => {
  test('with no ways set, it offers the MCP address to copy', () => {
    const c = drawIn(<AgentBox a={{ mcpUrl: 'https://hub.example/mcp', ways: [] }} />).container;
    expect(c.querySelector('.agent code')?.textContent).toBe('https://hub.example/mcp');
    expect(c.querySelector('.agent button')?.getAttribute('aria-label')).toBe('Copy the MCP address');
    expect(c.querySelector('.way')).toBeNull();
  });

  test('each way says how: a link to open, a command to run once, never the bare address', () => {
    const c = drawIn(
      <AgentBox
        a={{
          mcpUrl: 'https://hub.example/mcp',
          ways: [
            { client: 'copilot', name: 'Microsoft Copilot', action: { kind: 'open', href: 'https://teams.example/app', label: 'Open in Teams' } },
            { client: 'claude-code', name: 'Claude Code', action: { kind: 'run', command: 'claude mcp add vantage https://hub.example/mcp' } },
          ],
        }}
      />,
    ).container;
    const ways = [...c.querySelectorAll('.way')];
    expect(ways.map((w) => w.getAttribute('data-client'))).toEqual(['copilot', 'claude-code']);
    const open = ways[0]!.querySelector('a');
    expect(open?.textContent).toBe('Open in Teams');
    expect(open?.getAttribute('href')).toBe('https://teams.example/app');
    expect(ways[1]!.querySelector('p')?.textContent).toBe('Run this once in a terminal:');
    expect(ways[1]!.querySelector('code')?.textContent).toBe('claude mcp add vantage https://hub.example/mcp');
    expect([...c.querySelectorAll('code')].map((x) => x.textContent)).not.toContain('https://hub.example/mcp');
  });
});
