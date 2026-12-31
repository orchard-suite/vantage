/**
 * Sprout's panel beside another Orchard app's page (VAN-5030, ORC-0063
 * point 13): the hub's own chat, in the dock the hub's pages use, so the
 * list of conversations and each answer are the same ones. The app outside
 * opens and closes it, says which page the person is on, and runs what
 * Sprout asks of that page. It runs on the browser's own sign-in to the
 * hub; with none, a small window signs the person in.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { PageRef } from '@orchard-suite/ui/sprout';
import { BESIDE_SIGNED_IN, SIGNED_IN_CHANNEL } from '../../../hub/src/web/app-paths.ts';
import { SPROUT_PAGE } from '../../../hub/src/sprout/contract.ts';
import { SpacePicker } from '../chat/start/space-picker.tsx';
import { SproutDock, useButtonFace, type MemberSide } from '../frame/dock.tsx';
import { useDock, type DockStore } from '../frame/dock-store.ts';
import { dockedAs } from '../frame/sprout-address.ts';
import { SproutFace } from '../frame/sprout-face.tsx';
import { HoverCards } from '../kit/hover-card.tsx';
import { Refused } from '../lib/api.ts';
import { FRAME_KEY, fetchFrame, type FrameModel } from '../lib/frame.ts';
import { leadLinks } from '../lib/router.ts';
import { useMember, type Member } from './member.ts';
import { goFullFrom } from './wire.ts';

type Door = { readonly kind: 'checking' } | { readonly kind: 'out'; readonly said?: string } | { readonly kind: 'in'; readonly configured: boolean };

const WINDOW = 'popup,width=520,height=680';

/**
 * Where a link in the panel goes: another conversation shows here, one of
 * the app's own pages opens in the app, and everything else opens in a tab
 * of its own, so neither the panel nor the app's page is lost.
 */
export function followLink(to: URL, member: Member, from: DockStore): void {
  if (member.owns(to)) return member.tell({ kind: 'go', href: to.href });
  if (to.origin !== location.origin || (to.pathname !== SPROUT_PAGE && !to.pathname.startsWith(`${SPROUT_PAGE}/`))) return void window.open(to.href, '_blank', 'noopener');
  from.show(dockedAs(`${to.pathname}${to.search}`, undefined));
  if (to.hash && to.hash !== location.hash) location.replace(to.hash);
}

const aKind = (kind: string): string => `${/^[aeiou]/i.test(kind) ? 'an' : 'a'} ${kind}`;

/** What Sprout sees of the page beside it, said over the message box. */
function Sees({ page }: { readonly page: PageRef | null }) {
  if (!page) return null;
  const thing = page.things?.[0];
  return (
    <p className="m-0 px-1 pb-1.5 text-muted text-s leading-4.5 wrap-anywhere" data-sprout-sees>
      Sprout sees this page: <b className="font-medium text-ink2">{thing && thing.kind !== 'page' ? `${thing.title}, ${aKind(thing.kind)}` : page.title}</b>
      {page.selected ? ', and the words you selected' : null}
    </p>
  );
}

/** The dock, while the hub knows the person: the app hears what its button should say. */
function Chat({ member, from, configured }: { readonly member: Member; readonly from: DockStore; readonly configured: boolean }) {
  const { page } = useMember(member);
  const { open } = useDock(from);
  const { face, news } = useButtonFace(from, open);
  useEffect(() => member.tell({ kind: 'state', face, news }), [member, face, news]);
  const side = useMemo(
    (): MemberSide => ({
      page: { read: member.read, act: member.act },
      sees: <Sees page={page} />,
      full: (conversation, today) => goFullFrom(member, conversation, today),
    }),
    [member, page],
  );
  return <SproutDock configured={configured} page={undefined} from={from} member={side} />;
}

export function Beside({ member, from }: { readonly member: Member; readonly from: DockStore }) {
  const [door, setDoor] = useState<Door>({ kind: 'checking' });
  const { open } = useDock(from);
  const { app } = useMember(member);
  const client = useQueryClient();

  // Whether the browser holds a sign-in to the hub: the panel reads the frame as the person, as every hub page does.
  const check = useCallback(async (): Promise<void> => {
    try {
      const frame = await fetchFrame(client.getQueryData<FrameModel>(FRAME_KEY));
      client.setQueryData(FRAME_KEY, frame);
      setDoor((was) => (was.kind === 'in' && was.configured === frame.sprout.configured ? was : { kind: 'in', configured: frame.sprout.configured }));
    } catch (e) {
      // A hub that is down for a moment leaves the chat as it is; one that knows no one, or sends the panel to a sign-in page it may not read, asks for the window.
      const down = e instanceof Refused && e.status >= 500;
      setDoor((was) => (down && was.kind === 'in' ? was : { kind: 'out', ...(down ? { said: 'The hub did not answer. Try again in a moment.' } : {}) }));
    }
  }, [client]);
  // Opened again after a while, the panel makes sure of the sign-in first.
  useEffect(() => void check(), [check, open]);

  const out = door.kind === 'out';
  useEffect(() => {
    if (!out) return;
    const again = (): void => void check();
    const through = new BroadcastChannel(SIGNED_IN_CHANNEL);
    through.addEventListener('message', again);
    addEventListener('focus', again);
    return () => {
      through.close();
      removeEventListener('focus', again);
    };
  }, [out, check]);
  useEffect(() => leadLinks((to) => followLink(to, member, from)), [member, from]);

  // The chat waits for the app's hello, which says how wide the window is.
  if (door.kind === 'in' && app !== undefined)
    return (
      <div className="spane">
        <Chat member={member} from={from} configured={door.configured} />
        <SpacePicker />
        <HoverCards />
      </div>
    );
  return (
    <div className="spane">
      <main className="spane-out" aria-busy={!out}>
        <SproutFace state={out ? 'resting' : 'working'} size={40} label="Sprout" />
        {out ? (
          <>
            <h2>Sprout</h2>
            <p>Sign in to Vantage to ask Sprout about this page.</p>
            <button type="button" className="btn primary" onClick={() => void window.open(BESIDE_SIGNED_IN, 'vantage-sign-in', WINDOW)}>
              Sign in
            </button>
            <button type="button" className="btn" onClick={() => from.close()}>
              Close
            </button>
            {door.said ? <p role="status">{door.said}</p> : null}
          </>
        ) : null}
      </main>
    </div>
  );
}
