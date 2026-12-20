/**
 * An item's plan (VAN-5011): the roadmap surface over the item and every
 * item below it, at any depth, with the way back to the item and up to its
 * parent's plan. A card opens its page.
 */
import { PageHeader } from '../kit/marks.tsx';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { Roadmap } from '../kit/roadmap.tsx';

export function PartsView({ view: m }: { readonly view: ViewOf<'parts'> }) {
  return (
    <div className="dec-page">
      <PageHeader
        tile={{ form: 'icon', icon: 'tree' }}
        above={<span className="ref">{m.key} · parts</span>}
        title={m.title}
        help={`${m.key} and every part below it, at any depth. A card opens its page.`}
        actions={
          <>
            <a className="btn ghost sm" href={m.self}>
              Back to {m.key}
            </a>
            {m.up ? (
              <a className="btn ghost sm" href={m.up.href}>
                Up to {m.up.key}'s parts
              </a>
            ) : null}
          </>
        }
      />
      <Roadmap m={m.mount} />
    </div>
  );
}
