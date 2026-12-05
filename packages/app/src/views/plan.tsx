/**
 * An item's plan (VAN-5011): the roadmap surface over the item and every
 * item below it, at any depth, with the way back to the item and up to its
 * parent's plan. A card opens its page.
 */
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { Roadmap } from '../kit/roadmap.tsx';

export function PlanView({ view: m }: { readonly view: ViewOf<'plan'> }) {
  return (
    <div className="dec-page">
      <header className="dec-head">
        <span className="ref">{m.key} · plan</span>
        <h1>{m.title}</h1>
        <div className="ws-meta">
          <a className="btn ghost sm" href={m.self}>
            Back to {m.key}
          </a>
          {m.up ? (
            <a className="btn ghost sm" href={m.up.href}>
              Up to {m.up.key}'s plan
            </a>
          ) : null}
          <span>{m.key} and every part below it, at any depth. A card opens its page.</span>
        </div>
      </header>
      <Roadmap m={m.mount} />
    </div>
  );
}
