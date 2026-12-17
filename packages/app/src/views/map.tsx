/**
 * Orchestrate (VAN-3126, VAN-3180): a person's own, or a space's. Mine (a
 * person's work), Ours (their programs, or the work that serves a space),
 * and Everything switch what it draws. It opens on Initiatives, with the
 * orders in motion above it; Builders and Timeline take the whole frame.
 * One thin bar names it above, and the roadmap's own controls join that
 * bar, so they cost one row. A person's own Orchestrate that cannot hold
 * anything yet says what it holds.
 */
import { useRef, useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { Roadmap } from '../kit/roadmap.tsx';
import { EmptyState } from '../kit/empty-state.tsx';
import { useFrame } from '../lib/frame.ts';
import { InMotion } from './orders.tsx';

/** The look the page opens on: the one its address keeps, else Initiatives. */
const lookAt = (): string => new URL(location.href).searchParams.get('roadmap') ?? 'initiatives';

export function MapView({ view: m }: { readonly view: ViewOf<'map'> }) {
  const bar = useRef<HTMLElement>(null);
  const [look, setLook] = useState(lookAt);
  const { facts } = useFrame().shell;
  // A person who leads no program and has no agent reads what their own Orchestrate holds and how it fills; Everything still draws (VAN-5066).
  const fresh = m.whose === 'person' && !facts.programs && !facts.agents && m.modes.some((o) => o.id === 'mine' && o.on);
  return (
    <div className="fills map-page">
      <header className="map-bar" ref={bar}>
        <h1 title={m.about}>{m.title}</h1>
        <div className="seg" role="group" aria-label="What Orchestrate draws">
          {m.modes.map((o) => (
            <a key={o.id} href={o.href} {...(o.on ? { 'aria-current': 'page' as const } : {})}>
              {o.text}
            </a>
          ))}
        </div>
      </header>
      {fresh ? null : look === 'initiatives' ? <InMotion v={m.orders} /> : null}
      {fresh ? <EmptyState spot="orchestrate" size="l" /> : <Roadmap m={m.mount} barAt={bar} onLook={setLook} />}
    </div>
  );
}
