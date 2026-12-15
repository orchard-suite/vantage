import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { GovModel } from '../../../hub/src/web/governance-page.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { RulesPart } from './governance.tsx';

withDom();
withWire();

const SCOPE = { id: 'dock', name: 'Dock', kind: 'department', depth: 1, open: true, rulesFromId: '', parent: 'Harbor Co', topics: 'hands out 1 topic', hands: [{ topic: 'Platform (platform)', to: 'to Dock, lead nina', applies: 'Applies when you build on the platform' }], makeHome: false, governs: true };

const VIEW: GovModel = {
  readOnly: false,
  scopes: [{ id: 'harbor', name: 'Harbor Co', kind: 'organization', depth: 0, open: false, rulesFromId: '', hands: [], makeHome: true, governs: false }, SCOPE],
  options: [
    { id: 'harbor', name: 'Harbor Co' },
    { id: 'dock', name: 'Dock' },
  ],
  history: [{ batch: 'b1', at: '2099-04-02T15:00:00.000Z', by: 'nina', changes: 'dock takes house lines from harbor', undoes: false }],
  undo: true,
};

const ANSWER = { status: 'dry run', changes: ['dock takes house lines from harbor'], moves: [{ scope: 'dock', edition: 3, added: ['HBR-2001'], removed: [] }], editions: 1 };

describe('governance', () => {

  test('Preview sends the change as a dry run and says what it would move', async () => {
    const sent = wire(() => ANSWER);
    const c = drawIn(<RulesPart m={VIEW} />).container;
    const form = c.querySelector<HTMLFormElement>('form.gov-edit')!;
    fireEvent.change(form.querySelector('[name=rules_from]')!, { target: { value: 'harbor' } });
    fireEvent.submit(form, { submitter: form.querySelector('[value=preview]') });
    await settle();
    expect(sent).toEqual([{ url: '/api/v1/governance/domains/changes', method: 'POST', body: { changes: [{ what: 'rules_from', scope: 'dock', from: 'harbor' }], dry_run: true } }]);
    expect(form.querySelector('.gov-answer')?.textContent).toBe('Would change: dock takes house lines from harbor. dock version 3: gains HBR-2001. 1 versions update.');
  });

  test('Undo previews first, then undoes on the second press', async () => {
    const sent = wire(() => ANSWER);
    const c = drawIn(<RulesPart m={VIEW} />).container;
    const undo = (): HTMLButtonElement => c.querySelector<HTMLButtonElement>('.gov-table button')!;
    fireEvent.click(undo());
    await settle();
    expect(undo().textContent).toBe('Undo it');
    fireEvent.click(undo());
    await settle();
    expect(sent.map((s) => (s.body as { dry_run: boolean }).dry_run)).toEqual([true, false]);
  });

});
