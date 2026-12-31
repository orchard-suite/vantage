/**
 * Sprout's pane inside Word, Excel, PowerPoint, and Outlook (VAN-5030 point 4): the
 * same conversations and tools as the hub's chat, in the dock the hub's
 * pages use. The pane signs the person in through a window of the app's
 * own the first time (door-host.ts), and keeps the session after.
 */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { HoverCards } from '../kit/hover-card.tsx';
import { Refused } from '../lib/api.ts';
import { carrySession } from '../lib/door.ts';
import { FRAME_KEY, fetchFrame } from '../lib/frame.ts';
import { leadLinks } from '../lib/router.ts';
import { DockStore } from '../frame/dock-store.ts';
import { conversationAt } from '../frame/sprout-address.ts';
import { SpacePicker } from '../chat/start/space-picker.tsx';
import { SproutDock } from '../frame/dock.tsx';
import { SproutFace } from '../frame/sprout-face.tsx';
import type { DoorHost } from './door-host.ts';
import { keepSession, keptSession } from './sign-in.ts';
import { pointAt, type Told } from './mail.ts';
import { useStarters } from './starters.ts';
import { starterPicked } from '../lib/telemetry.ts';
import { leavePane } from './pane-left.ts';
import { didIt } from '../lib/did.ts';

type PaneState = { readonly kind: 'checking' } | { readonly kind: 'out'; readonly said?: string } | { readonly kind: 'in'; readonly configured: boolean };

const NEVER = (): (() => void) => () => undefined;
const NOTHING = (): undefined => undefined;

/** The pane's own dock: always open, and remembered by the pane. */
const paneDock = new DockStore(typeof localStorage === 'undefined' ? undefined : localStorage);

/**
 * Where a link in the pane goes. Another conversation shows in the pane,
 * which draws the same conversations, with the quote its hash names shown;
 * everything else opens in the person's browser, and the pane stays.
 */
function openFrom(to: URL, door: DoorHost | undefined): void {
  const conversation = to.origin === location.origin ? conversationAt(to.pathname) : null;
  if (conversation === null) {
    if (door) door.openOutside(to.href);
    else window.open(to.href, '_blank', 'noopener');
    return;
  }
  paneDock.show(conversation);
  // Office's script takes the history calls away, so the hash is set the plain way.
  if (to.hash && to.hash !== location.hash) location.replace(to.hash);
}

export function Pane({ door, origin, storage = localStorage }: { readonly door: DoorHost | undefined; readonly origin: string; readonly storage?: Storage }) {
  const [state, setState] = useState<PaneState>({ kind: 'checking' });
  const client = useQueryClient();

  // Whether the hub takes the session the pane holds: it reads the frame as the person.
  const check = useCallback(async (): Promise<void> => {
    const kept = keptSession(storage);
    if (!kept) return setState({ kind: 'out' });
    carrySession(kept);
    try {
      const frame = await fetchFrame();
      // The pane draws the hub's own chat, which reads the person's frame as every hub page does.
      client.setQueryData(FRAME_KEY, frame);
      // The page knew no one when it was served, so it takes the person's look now, as the hub's pages do.
      if (frame.user.theme === 'light' || frame.user.theme === 'dark') document.documentElement.setAttribute('data-theme', frame.user.theme);
      paneDock.open();
      setState({ kind: 'in', configured: frame.sprout.configured });
    } catch (e) {
      if (!(e instanceof Refused) || (e.status !== 401 && e.status !== 403)) return setState({ kind: 'out', said: 'The hub did not answer. Try again in a moment.' });
      keepSession(undefined, storage);
      carrySession(undefined);
      setState({ kind: 'out' });
    }
  }, [storage, client]);

  useEffect(() => void check(), [check]);
  useEffect(() => leadLinks((to) => openFrom(to, door)), [door]);

  // A message points at what the app has open beside the pane, so "this" is the email the person reads.
  const told = useRef<Told | undefined>(undefined);
  const pointsNow = useCallback((conversation: string | null) => {
    const next = pointAt(door?.open?.(), conversation, told.current);
    told.current = next.told;
    if (door?.deed) didIt(door.deed);
    return next.points;
  }, [door]);

  // Send to Chief of Staff may take this panel's place; it brings the pane back when it is done.
  useEffect(() => leavePane(storage), [storage]);
  // The ideas follow the email as the person picks another beside an open pane.
  useSyncExternalStore(door?.onOpen ?? NEVER, door?.open ?? NOTHING);
  const offer = useStarters(door, state.kind === 'in', storage);
  const starters = typeof offer === 'object' ? { ...offer, onPick: (id: string) => starterPicked('outlook', id) } : offer;

  const signIn = (): void => {
    if (!door) return setState({ kind: 'out', said: 'Open Sprout inside Word, Excel, PowerPoint, or Outlook to sign in.' });
    door.signIn(origin).then(
      (s) => {
        keepSession(s, storage);
        void check();
      },
      (e: unknown) => setState({ kind: 'out', said: e instanceof Error ? e.message : 'The sign-in did not finish.' }),
    );
  };

  if (state.kind === 'in')
    return (
      <div className="spane">
        <SproutDock configured={state.configured} page={undefined} from={paneDock} inPane pointsNow={pointsNow} starters={starters} />
        <SpacePicker />
        <HoverCards />
      </div>
    );
  return (
    <div className="spane">
    <main className="spane-out" aria-busy={state.kind === 'checking'}>
      <SproutFace state={state.kind === 'checking' ? 'working' : 'resting'} size={40} label="Sprout" />
      {state.kind === 'out' ? (
        <>
          <h1>Sprout</h1>
          <p>{door?.invite ?? 'Sign in to your hub to ask Sprout.'}</p>
          <button type="button" className="btn primary" onClick={signIn}>
            Sign in
          </button>
          {state.said ? <p role="status">{state.said}</p> : null}
        </>
      ) : null}
    </main>
    </div>
  );
}
