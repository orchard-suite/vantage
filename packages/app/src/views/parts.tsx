/**
 * An item's plan (VAN-5011): the roadmap surface over the item and every
 * item below it, at any depth, with the way back to the item. The surface's
 * level bar goes up to its parents (VAN-3051). A card opens its page. On a
 * phone the top bar names the item and goes back to it.
 */
import { useBarName, usePhone } from '../frame/page-bar.ts';
import { PageHeader } from '../kit/marks.tsx';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { Roadmap } from '../kit/roadmap.tsx';

export function PartsView({ view: m }: { readonly view: ViewOf<'parts'> }) {
  const phone = usePhone();
  useBarName(phone ? `${m.key} · parts` : undefined);
  return (
    <div className="dec-page">
      <PageHeader
        title={m.title}
        {...(phone
          ? {}
          : {
              tile: { form: 'icon', icon: 'tree' } as const,
              above: <span className="ref">{m.key} · parts</span>,
              actions: (
                <a className="btn ghost sm" href={m.self}>
                  Back to {m.key}
                </a>
              ),
            })}
      />
      <Roadmap m={m.mount} />
    </div>
  );
}
