/** Sprout's pane in Word, PowerPoint, and Outlook signs the person in through the app's own window, keeps the session, and shows the dock (VAN-5030 points 3 and 4). */
import { withDom } from '../testing/dom.ts';
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, render } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Reply, settle, wire, withWire } from '../testing/wire.ts';
import { testFrame } from '../testing/frame.tsx';
import { carrySession } from '../lib/door.ts';
import { composerDrafts } from '../chat/composer/draft-store.ts';
import { officeDoor, type DoorHost } from './door-host.ts';
import type { DialogArg, OfficeApi } from './office-host.ts';
import { navigate, openOutside } from '../lib/router.ts';
import { followMail, type Mailbox, type MailOffice } from './mail.ts';
import { Pane } from './pane.tsx';
import { SendPage } from './send-page.tsx';
import { keptSession } from './sign-in.ts';
import { readFileSync } from 'node:fs';

withDom();
withWire();
afterEach(() => carrySession(undefined));

function memory(): Storage {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } as unknown as Storage;
}

/** Office, standing in: its dialog opens at once and its page sends `message`. */
function office(message: string, opened: string[], browser: string[] = []): OfficeApi {
  return {
    onReady: async () => ({ host: 'Word' }),
    EventType: { DialogMessageReceived: 'message', DialogEventReceived: 'event' },
    context: {
      requirements: { isSetSupported: () => true },
      ui: {
        openBrowserWindow: (url) => void browser.push(url),
        displayDialogAsync: (url, _o, done) => {
          opened.push(url);
          const handlers = new Map<string, (a: DialogArg) => void>();
          done({ status: 'succeeded', value: { addEventHandler: (t, h) => void handlers.set(t, h), close: () => undefined } });
          setTimeout(() => handlers.get('message')?.({ message }), 0);
        },
      },
    },
  };
}

const withTheme = (f: ReturnType<typeof testFrame>) => ({ ...f, user: { ...f.user, theme: 'dark' as const } });

const hub = (signedIn: () => boolean) => (url: string) => (url.includes('/api/app/frame') ? (signedIn() ? withTheme(testFrame()) : new Reply(401, { error: 'sign in' })) : url.includes('/models') ? { models: [], default: '', reach: { state: 'ready', checkedAt: '2026-01-05T09:00:00.000Z' } } : { configured: true, conversations: [] });

const draw = (door: DoorHost | undefined, storage: Storage) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Pane door={door} origin="https://hub.example.com" storage={storage} />
    </QueryClientProvider>,
  );

describe("Sprout's Office pane", () => {
  test('signs in through the dialog on the hub, keeps the session, and opens the dock', async () => {
    const storage = memory();
    let signedIn = false;
    wire(hub(() => signedIn));
    const opened: string[] = [];
    const v = draw(officeDoor(office(JSON.stringify({ session: 'sealed', csrf: 'c1' }), opened), 'Word'), storage);
    await settle();
    v.getByText('Sign in to your hub to ask Sprout about this file.');
    signedIn = true;
    fireEvent.click(v.getByRole('button', { name: 'Sign in' }));
    await settle();
    await settle();
    expect(opened).toEqual(['https://hub.example.com/office/signed-in']);
    expect(keptSession(storage)).toEqual({ session: 'sealed', csrf: 'c1' });
    expect(v.getByRole('complementary', { name: 'Sprout' })).toBeTruthy();
    // The pane takes the person's own look once it knows them.
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    // A pane has no close and no full screen: the app opens and closes it.
    expect(v.queryByRole('button', { name: 'Close Sprout' })).toBeNull();
    expect(v.queryByRole('button', { name: 'Full screen' })).toBeNull();
  });

  test('a session the hub no longer takes is dropped, and a plain browser tab says where to sign in', async () => {
    const storage = memory();
    storage.setItem('vantage.pane.session', JSON.stringify({ session: 'old', csrf: 'c0' }));
    wire(hub(() => false));
    const v = draw(undefined, storage);
    await settle();
    expect(keptSession(storage)).toBeUndefined();
    fireEvent.click(v.getByRole('button', { name: 'Sign in' }));
    v.getByText('Open Sprout inside Word, Excel, PowerPoint, or Outlook to sign in.');
  });


  test('nothing in the pane replaces the chat: links, downloads, and moves the code makes open in the browser, and another conversation shows in the pane', async () => {
    const storage = memory();
    storage.setItem('vantage.pane.session', JSON.stringify({ session: 's', csrf: 'c' }));
    const asked = wire(hub(() => true));
    const browser: string[] = [];
    const push = history.pushState;
    // Office's own script takes this call away.
    Object.assign(history, { pushState: null });
    try {
      const v = draw(officeDoor(office('', [], browser), 'Outlook'), storage);
      await settle();
      await settle();
      const at = location.href;
      const click = (href: string, more: Record<string, string> = {}) => {
        const a = Object.assign(document.createElement('a'), { href });
        for (const [k, x] of Object.entries(more)) a.setAttribute(k, x);
        document.body.append(a);
        const went = fireEvent.click(a);
        a.remove();
        return went;
      };
      const hubAt = (path: string) => new URL(path, location.origin).href;
      fireEvent.click(v.getByRole('link', { name: 'Tune' }));
      expect(browser.splice(0)).toEqual([v.getByRole('link', { name: 'Tune' }).getAttribute('href')!].map(hubAt));
      click('/w/harbor/berth-deck');
      click('https://example.com/a', { target: '_blank' });
      click('/api/sprout/conversations/c1/rows.xlsx?call=t1', { download: '', 'data-full': '' });
      navigate('/w/harbor/decisions/HAR-2001');
      openOutside('/files/DOC1');
      expect(browser.splice(0)).toEqual(['/w/harbor/berth-deck', 'https://example.com/a', '/api/sprout/conversations/c1/rows.xlsx?call=t1', '/w/harbor/decisions/HAR-2001', '/files/DOC1'].map(hubAt));
      // A part of an answer, and a file the page made, are the browser's own.
      expect(click('#user-content-steps')).toBe(true);
      history.replaceState(null, '', at);
      act(() => void click('/sprout/c7'));
      await settle();
      expect(browser).toEqual([]);
      expect(location.href).toBe(at);
      expect(asked.some((s) => s.url.includes('/conversations/c7'))).toBe(true);
      fireEvent.click(v.getByRole('button', { name: 'Chief of staff' }));
      v.unmount();
    } finally {
      Object.assign(history, { pushState: push });
    }
  });

  test('the chat and its dock leave the page only through the router, which a pane answers for', () => {
    const root = new URL('..', import.meta.url).pathname;
    const files = [...new Bun.Glob('{chat,frame}/**/*.{ts,tsx}').scanSync(root)].filter((f) => !/\.test(ing)?\./.test(f) && (f.startsWith('chat/') || /^frame\/(dock|tune|chief)/.test(f)));
    expect(files.length).toBeGreaterThan(100);
    expect(files.filter((f) => /window\.open\(|location\.(assign|replace)\(|location\.href\s*=[^=]|history\.(push|replace)State/.test(readFileSync(`${root}${f}`, 'utf8')))).toEqual([]);
  });

  test('a new chat in Outlook offers what Sprout can do with the open email; a press fills the box after words typed there and sends nothing, and a person whose tools read no mail is offered none of it', async () => {
    const mailbox = { item: { internetMessageId: '<a@example.com>', subject: 'Moved shelf dates', from: { displayName: 'Grace Example' } } };
    const outlook = (): DoorHost => {
      const o = office('', []);
      return officeDoor({ ...o, context: { ...o.context, mailbox } }, 'Outlook');
    };
    const kept = (): Storage => {
      const m = memory();
      m.setItem('vantage.pane.session', JSON.stringify({ session: 's', csrf: 'c' }));
      return m;
    };
    const answers = (mail: boolean) => (url: string) => (url.includes('/api/office/reads') ? { mail, files: false } : hub(() => true)(url));
    const sent = wire(answers(true));
    const v = draw(outlook(), kept());
    await settle();
    await settle();
    v.getByText('Moved shelf dates');
    act(() => composerDrafts.setPrompt('', 'Hello.'));
    fireEvent.click(v.getByRole('button', { name: /Make this a work item/ }));
    fireEvent.click(v.getByRole('button', { name: /Draft a reply from our work/ }));
    await settle();
    const words = composerDrafts.read('').prompt;
    expect(words).toStartWith('Hello.\n\nDraft a reply to this email');
    expect(words).not.toContain('Make a work item');
    expect(sent.filter((s) => s.method !== 'GET')).toEqual([]);
    v.unmount();
    act(() => composerDrafts.clear(''));
    wire(answers(false));
    const none = draw(outlook(), kept());
    await settle();
    await settle();
    expect(none.getAllByRole('button', { name: /\?/ }).map((b) => b.firstChild?.textContent)).toEqual(['What waits on me?', 'Where does a project stand?']);
    expect(none.queryByText('Moved shelf dates')).toBeNull();
    expect(none.container.textContent).not.toContain('meetings');
  });

  test('with the Reading Pane hidden, the send button takes the one email selected in the list and no other, a blocked window waits for a press, and the pane follows the selection', async () => {
    const heard: (() => void)[] = [];
    let selected: { internetMessageId: string; subject: string }[] = [];
    const mailbox: Mailbox = { item: null, getSelectedItemsAsync: (done) => done({ status: 'succeeded', value: selected }), addHandlerAsync: (_e, h) => void heard.push(h) };
    const outlook: MailOffice = { context: { mailbox, requirements: { isSetSupported: () => true } }, EventType: { SelectedItemsChanged: 'selected' } };
    const pick = async (...all: typeof selected) => {
      selected = all;
      await act(async () => heard.forEach((h) => h()));
    };
    const plum = { internetMessageId: '<plum@example.com>', subject: 'Plums' };
    const fig = { internetMessageId: '<fig@example.com>', subject: 'Figs' };
    const opened: string[] = [];
    let blocked = false;
    let left = 0;
    const open = async () => {
      const v = render(<SendPage door={{ follow: followMail(outlook), open: (href) => !blocked && opened.push(href) > 0, leave: () => void left++ }} origin="https://hub.example.com" />);
      await settle();
      return v;
    };

    selected = [plum];
    (await open()).unmount();
    expect(opened.splice(0)).toEqual(['https://hub.example.com/go/tell?mail=%3Cplum%40example.com%3E&subject=Plums']);
    expect(left).toBe(1);

    selected = [plum, fig];
    const v = await open();
    v.getByText('You picked more than one email. Pick just one.');
    await pick();
    v.getByText('Pick an email in the list first.');
    await pick(fig);
    expect(opened).toEqual([]);
    fireEvent.click(v.getByRole('button', { name: 'Send' }));
    expect(opened.splice(0)).toHaveLength(1);
    v.unmount();

    blocked = true;
    left = 0;
    const b = await open();
    expect(left).toBe(0);
    b.getByRole('button', { name: 'Send' });
    b.unmount();

    const storage = memory();
    storage.setItem('vantage.pane.session', JSON.stringify({ session: 's', csrf: 'c' }));
    wire((url) => (url.includes('/api/office/reads') ? { mail: true, files: false } : hub(() => true)(url)));
    const o = office('', []);
    selected = [plum];
    const p = draw(officeDoor({ ...o, EventType: { ...o.EventType, SelectedItemsChanged: 'selected' }, context: { ...o.context, mailbox } }, 'Outlook'), storage);
    await settle();
    await settle();
    p.getByText('Plums');
    await pick(fig);
    p.getByText('Figs');
    await pick();
    expect(p.queryByText('Figs')).toBeNull();
    p.unmount();
  });
});
