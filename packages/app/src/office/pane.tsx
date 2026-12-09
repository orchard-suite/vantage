/**
 * Sprout's pane inside Word and PowerPoint (VAN-5030 point 4): the same
 * conversations and tools as the hub's chat, in the dock the hub's pages
 * use. The pane signs the person in through a dialog of the app's own the
 * first time, and keeps the session after (sign-in.ts).
 */
import { useCallback, useEffect, useState } from 'react';
import { Refused } from '../lib/api.ts';
import { carrySession } from '../lib/door.ts';
import { fetchFrame } from '../lib/frame.ts';
import { DockStore } from '../frame/dock-store.ts';
import { SproutDock } from '../frame/dock.tsx';
import { SproutFace } from '../frame/sprout-face.tsx';
import type { OfficeApi } from './office-host.ts';
import { keepSession, keptSession, signInWithDialog } from './sign-in.ts';

type PaneState = { readonly kind: 'checking' } | { readonly kind: 'out'; readonly said?: string } | { readonly kind: 'in'; readonly configured: boolean };

/** The pane's own dock: always open, and remembered by the pane. */
const paneDock = new DockStore(typeof localStorage === 'undefined' ? undefined : localStorage);

export function Pane({ office, origin, storage = localStorage }: { readonly office: OfficeApi | undefined; readonly origin: string; readonly storage?: Storage }) {
  const [state, setState] = useState<PaneState>({ kind: 'checking' });

  // Whether the hub takes the session the pane holds: it reads the frame as the person.
  const check = useCallback(async (): Promise<void> => {
    const kept = keptSession(storage);
    if (!kept) return setState({ kind: 'out' });
    carrySession(kept);
    try {
      const frame = await fetchFrame();
      paneDock.open();
      setState({ kind: 'in', configured: frame.sprout.configured });
    } catch (e) {
      if (!(e instanceof Refused) || (e.status !== 401 && e.status !== 403)) return setState({ kind: 'out', said: 'The hub did not answer. Try again in a moment.' });
      keepSession(undefined, storage);
      carrySession(undefined);
      setState({ kind: 'out' });
    }
  }, [storage]);

  useEffect(() => void check(), [check]);

  const signIn = (): void => {
    if (!office) return setState({ kind: 'out', said: 'Open this pane inside Word or PowerPoint to sign in.' });
    signInWithDialog(office, origin).then(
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
        <SproutDock configured={state.configured} page={undefined} from={paneDock} inPane />
      </div>
    );
  return (
    <div className="spane">
    <main className="spane-out" aria-busy={state.kind === 'checking'}>
      <SproutFace state={state.kind === 'checking' ? 'working' : 'resting'} size={40} label="Sprout" />
      {state.kind === 'out' ? (
        <>
          <h1>Sprout</h1>
          <p>Sign in to your hub to ask Sprout about this file.</p>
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
