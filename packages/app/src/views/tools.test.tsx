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
  summary: '1 of 2 personal templates on for everyone; 0 of 1 space install on.',
  notes: [],
  personal: [
    { template: 'mail', title: 'Mail', lines: ['The catalog offers version 3.', 'Never turned on.'], on: false, offers: 3, behind: false, holds: [{ tool: 'mail', level: 'draft', product: 'mail.example.com', does: 'Reads mail. Writes drafts.', nevers: ['Never does what the level above adds: send.'] }] },
    { template: 'files', title: 'Files', lines: ['The catalog offers version 5.', 'On for everyone at version 4, set by user@example.com on 2026-12-01.', 'Version 5 serves nobody until you turn it on.'], on: true, offers: 5, behind: true, holds: [] },
  ],
  installs: [{ id: 'i-9', template: 'ledger', workspace: 'harbor', lines: ['Gives Sprout its tools in harbor, for each person who belongs there.', 'Off.'], toggle: { on: false, label: 'ledger in harbor' } }],
  spaces: [],
  shelf: [{ tool: 'mail', product: 'mail.example.com', lines: ['Your mail.'], levels: [{ name: 'read', does: 'Reads mail.' }] }],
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

});
