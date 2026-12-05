import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { DrawingReport } from '../../../hub/src/api/share.ts';
import { drawIn } from '../testing/frame.tsx';
import { Reply, settle, wire, withWire } from '../testing/wire.ts';
import { ImportView, reportNotes } from './import.tsx';

withDom();
withWire();

const REPORT: DrawingReport = {
  filename: 'harbor.drawio',
  format: 'drawio',
  title: 'Harbor',
  counts: { shapes: 4, edges: 2, nodes: 3, containers: 1, relations: 2, dropped: 1, merged: 0 },
  pages: [
    { name: 'Page-1', view: 'Overview' },
    { name: 'Page-2', view: 'Ships' },
  ],
  warnings: ['A label was cut short.'],
  unmappedStyles: [],
  pictures: { matched: [], kept: [], missed: ['a', 'b'] },
  errors: [],
  typed: [{ id: 'db', name: 'Ledger', type: 'database' }],
  layout: 'keep',
};

const VIEW = { kind: 'import', workspace: 'harbor', name: 'Harbor', api: '/api/v1/workspaces/harbor/drawings' } as const;
const button = (c: HTMLElement, text: string): HTMLButtonElement => [...c.querySelectorAll('button')].find((b) => b.textContent === text)!;
const choose = (c: HTMLElement): File => {
  const file = new File(['<mxfile/>'], 'harbor.drawio');
  fireEvent.change(c.querySelector('input[type=file]')!, { target: { files: [file] } });
  return file;
};

describe('importing a drawing', () => {
  test('a chosen file is previewed, its report drawn, and nothing saved yet', async () => {
    const sent = wire(() => ({ report: REPORT }));
    const c = drawIn(<ImportView view={VIEW} />).container;
    expect(button(c, 'Import').disabled).toBe(true);
    const file = choose(c);
    await settle();
    expect(sent).toEqual([{ url: '/api/v1/workspaces/harbor/drawings?filename=harbor.drawio&preview=true', method: 'POST', body: file }]);
    expect(c.querySelector('.imp-steps [aria-current=step]')?.textContent).toBe('2Review');
    expect([...c.querySelectorAll('.imp-stat b')].map((b) => b.textContent)).toEqual(['3', '2', '1', '2']);
    expect([...c.querySelectorAll('.imp-pages b')].map((b) => b.textContent)).toEqual(['Overview', 'Ships']);
    expect(c.querySelector('.imp-drop')?.hasAttribute('hidden')).toBe(true);
    expect(button(c, 'Import 2 views').disabled).toBe(false);
  });

  test('the layout and changed types go with the save, and the new document opens', async () => {
    const sent = wire((url) => (url.includes('preview') ? { report: REPORT } : { url: '/d/harbor/harbor' }));
    const c = drawIn(<ImportView view={VIEW} />).container;
    choose(c);
    await settle();
    fireEvent.click(c.querySelector('input[value=auto]')!);
    fireEvent.change(c.querySelector('[aria-label="Type of Ledger"]')!, { target: { value: 'cache' } });
    fireEvent.click(button(c, 'Import 2 views'));
    await settle();
    expect(sent[1]?.url).toBe(`/api/v1/workspaces/harbor/drawings?filename=harbor.drawio&layout=auto&types=${encodeURIComponent('{"db":"cache"}')}`);
    expect(location.pathname).toBe('/d/harbor/harbor');
  });

  test('a file the hub cannot read says why, and Choose another starts over', async () => {
    wire(() => new Reply(422, { error: 'bad', details: { say: 'That is not a drawing.' } }));
    const c = drawIn(<ImportView view={VIEW} />).container;
    choose(c);
    await settle();
    expect(c.querySelector('[role=alert]')?.textContent).toBe('That is not a drawing.');
    fireEvent.click(button(c, 'Choose another'));
    expect(c.querySelector('[role=alert]')?.textContent).toBe('');
    expect(c.querySelector('.imp-drop')?.hasAttribute('hidden')).toBe(false);
  });

  test('notes put errors first, then warnings, dropped shapes, and missed icons', () => {
    expect(reportNotes({ ...REPORT, errors: ['Broken view.'] })).toEqual([
      ['bad', 'Broken view.'],
      ['warn', 'A label was cut short.'],
      ['warn', '1 shape was left out: it had no text, or nothing to attach to.'],
      ['warn', '2 icons had no match and are drawn as plain boxes.'],
    ]);
  });
});
