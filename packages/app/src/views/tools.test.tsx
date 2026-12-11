import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ToolsPage } from '../../../hub/src/web/tools.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { ToolsBody } from './tools.tsx';

withDom();
withWire();

const texts = (root: ParentNode, sel: string): string[] => [...root.querySelectorAll(sel)].map((e) => e.textContent ?? '');

const view = (o: Partial<ToolsPage> = {}): ToolsPage => ({
  summary: '1 of 2 personal templates on for everyone; 0 of 1 workspace install on.',
  notes: [],
  personal: [
    { template: 'mail', title: 'Mail', lines: ['The catalog offers version 3.', 'Never turned on.'], on: false, offers: 3, behind: false },
    { template: 'files', title: 'Files', lines: ['The catalog offers version 5.', 'On for everyone at version 4, set by user@example.com on 2026-12-01.', 'Version 5 serves nobody until you turn it on.'], on: true, offers: 5, behind: true },
  ],
  installs: [{ id: 'i-9', template: 'ledger', workspace: 'harbor', lines: ['Gives Sprout its tools in harbor, for each person who belongs there.', 'Off.'], toggle: { on: false, label: 'ledger in harbor' } }],
  offer: { templates: [{ name: 'ledger', title: 'Ledger' }], targets: [{ slug: 'harbor', name: 'Harbor' }, { slug: 'quay', name: 'Quay' }] },
  ...o,
});

/** Answers each of the page's questions in turn, and keeps what it asked. */
function asking(answers: readonly boolean[]): { readonly asked: string[]; restore(): void } {
  const asked: string[] = [];
  const was = window.confirm;
  window.confirm = (q?: string) => (asked.push(q ?? ''), answers[asked.length - 1] ?? true);
  return { asked, restore: () => void (window.confirm = was) };
}

describe("Sprout's tools, for an admin", () => {
  test('a template that is on offers Check as me, which says what the runtime holds for you or why not', async () => {
    const sent = wire((u) => (u.includes('/files/') ? { ok: true, tools: ['files.find'], signedIn: false } : { ok: false, why: 'unused' }));
    const c = drawIn(<ToolsBody m={view()} />).container;
    const [mail, files] = [...c.querySelectorAll('#personal .st-tr')];
    expect(mail!.querySelector('.st-check')).toBeNull();
    fireEvent.click(files!.querySelector('.st-check button')!);
    await settle();
    expect(sent).toEqual([{ url: '/api/v1/switches/files/check', method: 'POST', body: undefined }]);
    expect(files!.querySelector('.st-check small')!.textContent).toBe('Held: files.find. You have not signed in for it yet; your first call says how.');
  });

  test('turning a personal template on asks first and names the version read; off asks nothing', async () => {
    const sent = wire();
    const q = asking([false, true]);
    try {
      const c = drawIn(<ToolsBody m={view()} />).container;
      const [mail, files] = [...c.querySelectorAll('#personal .st-tr')];
      expect(texts(mail!, '.st-who > small')).toEqual(['The catalog offers version 3.', 'Never turned on.']);
      fireEvent.click(mail!.querySelector('[role=switch]')!);
      await settle();
      expect(sent).toEqual([]);
      fireEvent.click(mail!.querySelector('[role=switch]')!);
      await settle();
      expect(q.asked[1]).toBe('Turn Mail on for everyone, at version 3? Sprout then holds its tools for each person, as that person.');
      expect(sent[0]).toEqual({ url: '/api/v1/switches/mail', method: 'PUT', body: { on: true, version: 3 } });
      fireEvent.click(files!.querySelector('[role=switch]')!);
      await settle();
      expect([q.asked.length, sent[1]]).toEqual([2, { url: '/api/v1/switches/files', method: 'PUT', body: { on: false } }]);
    } finally {
      q.restore();
    }
  });

  test('a template on at an older version offers the newer one; one the catalog offers no version of cannot be turned on', async () => {
    const sent = wire();
    const q = asking([true]);
    try {
      const gone = { template: 'notes', title: 'Notes', lines: ['The catalog offers no version of it now.', 'Never turned on.'], on: false, offers: null, behind: false };
      const c = drawIn(<ToolsBody m={view({ personal: [...view().personal, gone] })} />).container;
      const [mail, files, notes] = [...c.querySelectorAll('#personal .st-tr')];
      expect(texts(mail!, 'button.btn')).toEqual([]);
      fireEvent.click([...files!.querySelectorAll('button.btn')].find((b) => b.textContent === 'Turn on version 5')!);
      await settle();
      expect(sent[0]).toEqual({ url: '/api/v1/switches/files', method: 'PUT', body: { on: true, version: 5 } });
      expect((notes!.querySelector('[role=switch]') as HTMLButtonElement).disabled).toBe(true);
    } finally {
      q.restore();
    }
  });

  test('installs a workspace template, switches it, and removes it through the jobs API', async () => {
    const sent = wire();
    const q = asking([true]);
    try {
      const c = drawIn(<ToolsBody m={view()} />).container;
      const form = c.querySelector('#workspaces form') as HTMLFormElement;
      fireEvent.change(form.querySelector('[name=workspace]')!, { target: { value: 'quay' } });
      fireEvent.submit(form);
      await settle();
      expect(sent[0]).toEqual({ url: '/api/v1/installs', method: 'POST', body: { template: 'ledger', workspace: 'quay' } });
      const row = c.querySelector('#workspaces .st-tr')!;
      fireEvent.click(row.querySelector('[role=switch]')!);
      await settle();
      expect(sent[1]).toEqual({ url: '/api/v1/installs/i-9/switch', method: 'POST', body: { on: true } });
      fireEvent.click(row.querySelector('button.danger')!);
      await settle();
      expect(q.asked).toEqual(['Remove ledger from harbor? Sprout holds its tools there no more.']);
      expect(sent[2]).toMatchObject({ url: '/api/v1/installs/i-9', method: 'DELETE' });
    } finally {
      q.restore();
    }
  });

  test('says why nothing is held yet, and what is missing', () => {
    const { offer: _, ...bare } = view({ notes: ["This hub names no gate (JOB_RUNNER's gate), so Sprout holds no outside tool yet, whatever is on here."], personal: [], installs: [] });
    const c = drawIn(<ToolsBody m={bare} />).container;
    expect(texts(c, '.st-note')).toEqual(["This hub names no gate (JOB_RUNNER's gate), so Sprout holds no outside tool yet, whatever is on here.", 'The catalog offers no personal template.', 'No workspace template is installed.', 'The catalog offers no workspace template to install.']);
  });
});
