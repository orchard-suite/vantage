/**
 * The Map (VAN-3126): a person's own, or a space's, on one timeline. Mine
 * (Ours for a space) and Everything switch what it draws; far out a lane
 * is a program, a lane opens to its outcomes, and an outcome to its path.
 */
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { Roadmap } from '../kit/roadmap.tsx';

export function MapView({ view: m }: { readonly view: ViewOf<'map'> }) {
  return (
    <div className="dec-page wide">
      <header className="dec-head">
        <h1>{m.title}</h1>
        <div className="ws-meta">
          <div className="seg" role="group" aria-label="What the map draws" style={{ flex: 'none', flexWrap: 'nowrap' }}>
            {m.modes.map((o) => (
              <a key={o.id} href={o.href} {...(o.on ? { 'aria-current': 'page' as const } : {})}>
                {o.text}
              </a>
            ))}
          </div>
          <span>{m.about}</span>
        </div>
      </header>
      <Roadmap m={m.mount} />
    </div>
  );
}
