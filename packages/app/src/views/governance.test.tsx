import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { GovernanceView, said } from './governance.tsx';

withDom();
withWire();

const SCOPE = { id: 'dock', name: 'Dock', kind: 'department', depth: 1, open: true, rulesFromId: '', parent: 'Harbor Co', topics: 'hands out 1 topic', hands: [{ topic: 'Platform (platform)', to: 'to Dock, lead nina', applies: 'Applies when you build on the platform' }], makeHome: false, governs: true };

const VIEW: ViewOf<'governance'> = {
  kind: 'governance',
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
  test('draws the tree with each topic handed out, an editor where the reader governs, and the history', () => {
    const c = drawIn(<GovernanceView view={VIEW} />).container;
    expect([...c.querySelectorAll('.gov-tree > li')].map((l) => l.getAttribute('style'))).toEqual(['--d: 0;', '--d: 1;']);
    expect(c.querySelector('.gov-hand')?.textContent).toBe('Platform (platform) to Dock, lead ninaApplies when you build on the platform');
    expect(c.querySelectorAll('form.gov-edit')).toHaveLength(1);
    expect(c.querySelector('form.gov-edit [name=rules_from] option')?.textContent).toBe('Its parent (Harbor Co)');
    expect(c.querySelector('.gov-home button')?.textContent).toBe('Make its home');
    expect(c.querySelector('.gov-table tbody td:nth-child(3)')?.textContent).toBe('dock takes house lines from harbor');
  });

  test('Preview sends the change as a dry run and says what it would move', async () => {
    const sent = wire(() => ANSWER);
    const c = drawIn(<GovernanceView view={VIEW} />).container;
    const form = c.querySelector<HTMLFormElement>('form.gov-edit')!;
    fireEvent.change(form.querySelector('[name=rules_from]')!, { target: { value: 'harbor' } });
    fireEvent.submit(form, { submitter: form.querySelector('[value=preview]') });
    await settle();
    expect(sent).toEqual([{ url: '/api/v1/governance/domains/changes', method: 'POST', body: { changes: [{ what: 'rules_from', scope: 'dock', from: 'harbor' }], dry_run: true } }]);
    expect(form.querySelector('.gov-answer')?.textContent).toBe('Would change: dock takes house lines from harbor. dock version 3: gains HBR-2001. 1 versions update.');
  });

  test('a form with nothing changed says so and sends nothing', async () => {
    const sent = wire();
    const c = drawIn(<GovernanceView view={VIEW} />).container;
    fireEvent.submit(c.querySelector('form.gov-edit')!);
    await settle();
    expect(sent).toEqual([]);
    expect(c.querySelector('.gov-answer')?.textContent).toBe('Nothing to change yet.');
  });

  test('Undo previews first, then undoes on the second press', async () => {
    const sent = wire(() => ANSWER);
    const c = drawIn(<GovernanceView view={VIEW} />).container;
    const undo = (): HTMLButtonElement => c.querySelector<HTMLButtonElement>('.gov-table button')!;
    fireEvent.click(undo());
    await settle();
    expect(undo().textContent).toBe('Undo it');
    fireEvent.click(undo());
    await settle();
    expect(sent.map((s) => (s.body as { dry_run: boolean }).dry_run)).toEqual([true, false]);
  });

  test('a read-only reader sees no editor and no undo', () => {
    const c = drawIn(<GovernanceView view={{ ...VIEW, readOnly: true, undo: false, scopes: VIEW.scopes.map((s) => ({ ...s, governs: false, makeHome: false })) }} />).container;
    expect(c.querySelector('form')).toBeNull();
    expect(c.querySelector('.gov-table button')).toBeNull();
    expect(c.querySelector('.psub')?.textContent).toContain('Admins and area leads can change it.');
  });

  test('says a change that moves nothing in words', () => {
    expect(said({ status: 'unchanged', changes: [], editions: 0 })).toBe('Nothing changes.');
    expect(said({ status: 'saved', changes: ['a'], moves: [], editions: 0 })).toBe('Saved: a. No rule moves. 0 versions update.');
  });
});
