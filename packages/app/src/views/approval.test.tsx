import { withDom } from '../testing/dom.ts';
import { describe, expect, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { ApprovalModel } from '../../../hub/src/web/approval-model.ts';
import { drawIn } from '../testing/frame.tsx';
import { settle, wire, withWire } from '../testing/wire.ts';
import { ApprovalView } from './approval.tsx';

withDom();
withWire();

const FOUND: ApprovalModel = {
  found: true,
  key: 'orrery/run/r1',
  source: 'orrery',
  url: 'https://orrery.example.com/runs/r1',
  title: 'Apply: harbor gateway',
  facts: [['Approvals', '1 of 2: someone@example.com']],
  asked: { at: '2026-12-01T15:00:00.000Z', text: 'Dec 1, 9:00 AM CST' },
  acts: [
    { id: 'approve', title: 'Approve', primary: true, fields: [] },
    { id: 'decline', title: 'Decline', primary: false, fields: [{ name: 'why', label: 'Why', type: 'text', required: true }, { name: 'notify', label: 'Tell the team', type: 'check', required: false }] },
    { id: 'pick_window', title: 'Pick a window', out: 'https://orrery.example.com/runs/r1' },
  ],
  reason: { html: '<pre><code>+ resource</code></pre>' },
};

const draw = (approval: ApprovalModel = FOUND) => drawIn(<ApprovalView view={{ kind: 'approval', approval } satisfies ViewOf<'approval'>} />).container;

describe('an approval on its page', () => {
  test('who asked, the acts before the reason, and an act the page cannot draw opens in its system', () => {
    const c = draw();
    expect(c.querySelector('h1')?.textContent).toBe('Apply: harbor gateway');
    expect([...c.querySelectorAll('.ap-facts dt')].map((d) => d.textContent)).toEqual(['Approvals', 'Asked']);
    expect([...c.querySelectorAll('form.ap-act button')].map((b) => [b.textContent, b.className])).toEqual([
      ['Approve', 'btn sm primary'],
      ['Decline', 'btn sm'],
    ]);
    expect(c.querySelector('textarea[name=why]')?.hasAttribute('required')).toBe(true);
    const out = c.querySelector('.ap-acts > a.btn');
    expect([out?.textContent, out?.getAttribute('href')]).toEqual(['Pick a window in orrery', 'https://orrery.example.com/runs/r1']);
    expect(c.innerHTML.indexOf('ap-acts')).toBeLessThan(c.innerHTML.indexOf('ap-why'));
    expect(c.querySelector('.ap-why .dec-body')?.innerHTML).toBe('<pre><code>+ resource</code></pre>');
  });

  test("runs an act with its inputs, then opens the Desk; a failed run stays, in the system's words", async () => {
    const sent = wire(() => ({ state: 'succeeded' }));
    const c = draw();
    fireEvent.change(c.querySelector('textarea[name=why]')!, { target: { value: 'Not this week' } });
    fireEvent.click(c.querySelector('input[name=notify]')!);
    fireEvent.submit(c.querySelectorAll('form.ap-act')[1]!);
    await settle();
    expect(sent).toEqual([{ url: '/api/v1/approvals/act', method: 'POST', body: { key: 'orrery/run/r1', action: 'decline', inputs: { why: 'Not this week', notify: true } } }]);
    expect(location.pathname).toBe('/');
    c.remove();
    history.replaceState(null, '', '/approval?key=orrery%2Frun%2Fr1');
    wire(() => ({ state: 'failed', message: 'Run it from its page.', link: 'https://orrery.example.com/runs/r1' }));
    const again = draw();
    fireEvent.submit(again.querySelector('form.ap-act')!);
    await settle();
    expect(again.querySelector('[role=alert]')?.textContent).toBe('Run it from its page. https://orrery.example.com/runs/r1');
    expect(location.pathname).toBe('/approval');
  });

  test('one that no longer waits says so, and one with no act the reader may run says where to decide it', () => {
    expect(draw({ found: false }).textContent).toBe('This no longer waits on you. Someone decided it, it was withdrawn, or it is not yours to decide.');
    expect(draw({ ...FOUND, acts: [] }).querySelector('p.none')?.textContent).toBe('Nothing here is yours to run on it. Decide it in orrery.');
  });
});
