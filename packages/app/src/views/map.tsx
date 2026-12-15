/**
 * Orchestrate (VAN-3126, VAN-3180): a person's own, or a space's, on one timeline. Mine
 * (a person's work) or Ours (the work that serves a space) and Everything
 * switch what it draws; far out a lane
 * is a program, a lane opens to its outcomes, and an outcome to its path.
 * The timeline takes the whole frame: one thin bar names it above, and
 * the roadmap's own controls join that bar, so they cost one row.
 */
import { useRef } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { Roadmap } from '../kit/roadmap.tsx';

export function MapView({ view: m }: { readonly view: ViewOf<'map'> }) {
  const bar = useRef<HTMLElement>(null);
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
      <Roadmap m={m.mount} barAt={bar} />
    </div>
  );
}
