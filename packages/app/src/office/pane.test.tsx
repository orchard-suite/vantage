/** Sprout's pane in Word, PowerPoint, and Teams signs the person in through the app's own window, keeps the session, and shows the dock (VAN-5030 points 3 and 4). */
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
import { Pane } from './pane.tsx';
import { keptSession } from './sign-in.ts';

withDom();
withWire();
afterEach(() => carrySession(undefined));

function memory(): Storage {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) } as unknown as Storage;
}

/** Office, standing in: its dialog opens at once and its page sends `message`. */
function office(message: string, opened: string[]): OfficeApi {
  return {
    onReady: async () => ({ host: 'Word' }),
    EventType: { DialogMessageReceived: 'message', DialogEventReceived: 'event' },
    context: {
      ui: {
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
    v.getByText('Open Sprout inside Word, PowerPoint, Outlook, or Teams to sign in.');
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
});
