/**
 * Ask Sprout (VAN-5057 point 3): questions built from the page's own
 * numbers, under the asks. A press puts the question in Sprout's open
 * conversation, for the person to send.
 */
import type { WidgetData } from '../../../hub/src/web/today-model.ts';
import type { WidgetSize } from '../../../hub/src/widgets/kinds.ts';
import { useContext } from 'react';
import { dock } from '../frame/dock-store.ts';
import { Icon } from '../kit/icon.tsx';
import { CustomizeContext, Head } from './frame.tsx';

export function SproutWidget({ data, size }: { readonly data: WidgetData['sprout']; readonly size: WidgetSize }) {
  const editing = useContext(CustomizeContext) !== undefined;
  return (
    <section className={`wg wg-sprout wg-${size}`} id="ask" aria-label="Ask Sprout">
      {editing ? <Head kind="sprout" size={size} icon="chat" /> : null}
      <div className="tw-bar">
        <button type="button" className="tw-ask" onClick={() => dock.open()}>
          <Icon name="chat" size={14} />
          Ask Sprout about today
        </button>
        {data.questions.map((q) => (
          <button key={q} type="button" className="tw-q" title="Puts the question in Sprout's open conversation, for you to send." onClick={() => dock.handOver(q)}>
            {q}
          </button>
        ))}
      </div>
    </section>
  );
}
