import { describe, expect, it } from 'bun:test';
import { RULE_SCRIPT } from './decisions-page.ts';
import { LIBRARY_SCRIPT } from './library.ts';
import { COMMENT_SCRIPT } from './record-page.ts';
import { WORK_SCRIPT } from './work-page.ts';

type Listener = (e: FakeEvent) => unknown;
type FakeEvent = { target: FakeForm; preventDefault: () => void };
type FakeForm = { dataset: Record<string, string>; classList: { contains: (c: string) => boolean }; closest: (sel: string) => FakeForm | null; querySelector: (sel: string) => { value: string } | null };

/** A page with the given scripts run on it, before any form exists, as the Inbox is when its pane loads a record later. */
function page(...scripts: string[]) {
  const listeners: Record<string, Listener[]> = {};
  const posts: { url: string; body: unknown }[] = [];
  const document = {
    addEventListener: (type: string, fn: Listener) => (listeners[type] ??= []).push(fn),
    querySelector: (sel: string) => (sel === 'meta[name=csrf]' ? { content: 'token' } : null),
    querySelectorAll: () => [],
    getElementById: () => null,
  };
  const fetch = async (url: string, init: { body: string }) => {
    posts.push({ url, body: JSON.parse(init.body) });
    return { ok: true, json: async () => ({}) };
  };
  const location = { reload: () => undefined };
  for (const s of scripts) new Function('document', 'fetch', 'location', s)(document, fetch, location);
  return {
    posts,
    /** Submits a form that arrived after the scripts ran, matching only the selectors it is given. */
    async submit(matches: string[], classes: string[], dataset: Record<string, string>) {
      const form: FakeForm = {
        dataset,
        classList: { contains: (c) => classes.includes(c) },
        closest: (sel) => (sel.split(',').some((s) => matches.includes(s.trim())) ? form : null),
        querySelector: (sel) => (sel === '[name=text]' ? { value: 'Looks right.' } : null),
      };
      for (const fn of listeners.submit ?? []) await fn({ target: form, preventDefault: () => undefined });
    },
  };
}

describe('forms the Inbox pane loads after the page', () => {
  it('accepts a record from the pane once, with the ruling body', async () => {
    const p = page(LIBRARY_SCRIPT, RULE_SCRIPT, WORK_SCRIPT, COMMENT_SCRIPT);
    await p.submit(['form[data-rule]'], ['dec-ruling'], { api: '/api/v1/decisions/SHOP-2001/rule', rule: 'accept' });
    expect(p.posts).toEqual([{ url: '/api/v1/decisions/SHOP-2001/rule', body: { accept: true } }]);
  });

  it('moves an item from the pane once, with the move body', async () => {
    const p = page(LIBRARY_SCRIPT, RULE_SCRIPT, WORK_SCRIPT, COMMENT_SCRIPT);
    await p.submit(['form.work-move'], ['work-move'], { api: '/api/v1/items/SHOP-1/move', to: 'done' });
    expect(p.posts).toEqual([{ url: '/api/v1/items/SHOP-1/move', body: { to: 'done' } }]);
  });

  it('comments on a record from the pane once, with the comment body', async () => {
    const p = page(LIBRARY_SCRIPT, RULE_SCRIPT, WORK_SCRIPT, COMMENT_SCRIPT);
    await p.submit(['form.dec-say'], ['dec-say'], { api: '/api/v1/decisions/SHOP-2001/comments' });
    expect(p.posts).toEqual([{ url: '/api/v1/decisions/SHOP-2001/comments', body: { text: 'Looks right.' } }]);
  });
});
