import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { drawIn, testFrame } from '../testing/frame.tsx';
import { ActsContext, type Acts } from '../lib/acts.tsx';
import { StartView } from './start.tsx';
import { WelcomeView } from './welcome.tsx';

withDom();

const real = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = real;
});

describe('the Welcome', () => {
  test('offers the starting moves in the reader\'s own space, and a project through the create dialog', () => {
    const asked: string[] = [];
    const acts: Acts = { act: (a) => void asked.push(a), say: () => undefined, refresh: async () => undefined };
    const { container, getByText } = drawIn(
      <ActsContext.Provider value={acts}>
        <WelcomeView view={{ kind: 'welcome', own: 'me' }} />
      </ActsContext.Provider>,
    );
    expect(container.querySelector('a[href="/settings/tokens#connect"]')).toBeTruthy();
    expect(container.querySelector('a[href="/import/me"]')).toBeTruthy();
    expect(container.querySelector('a[href="/new?in=me"]')).toBeTruthy();
    fireEvent.click(getByText('New project'));
    expect(asked).toEqual(['create:project']);
  });

  test('skipping it saves the preference', async () => {
    const sent: { url: string; body: unknown }[] = [];
    globalThis.fetch = (async (url: string, init: RequestInit = {}) => {
      sent.push({ url, body: JSON.parse(String(init.body)) });
      return new Response('{}', { headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;
    const { getByText } = drawIn(<WelcomeView view={{ kind: 'welcome' }} />);
    fireEvent.click(getByText('Skip to an empty Inbox'));
    await act(() => new Promise((r) => setTimeout(r, 0)));
    expect(sent).toEqual([{ url: '/api/v1/me/prefs', body: { 'welcome.seen': true } }]);
  });
});

describe('the start page', () => {
  test('offers the MCP address when no way is set, and each example in the reader\'s space', () => {
    const { container, getByLabelText } = drawIn(<StartView view={{ kind: 'start', own: 'me', examples: [{ id: 'shop', title: 'A shop', blurb: 'Its services', views: 2 }] }} />);
    expect(getByLabelText('Copy the MCP address')).toBeTruthy();
    const card = container.querySelector('.ex-card')!;
    expect(card.getAttribute('href')).toBe('/new?in=me&from=shop');
    expect(card.querySelector('img')?.getAttribute('src')).toBe('/starters/shop.svg');
    expect(card.querySelector('.views')?.textContent).toBe('2 views');
  });

  test('with ways set, it points at them and not the bare address', () => {
    const frame = testFrame({ agents: { mcpUrl: 'https://hub.example/mcp', ways: [{ client: 'claude-code', name: 'Claude Code', action: { kind: 'run', command: 'claude plugin install vantage@example' } }] } });
    const { queryByLabelText, getByText } = drawIn(<StartView view={{ kind: 'start', examples: [] }} />, frame);
    expect(queryByLabelText('Copy the MCP address')).toBeNull();
    expect(getByText(/Pick your assistant/)).toBeTruthy();
  });
});
