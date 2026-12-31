/**
 * Summarize, at the end of the line over an item's title. The press opens
 * the summary above the card (sprout-words.tsx), and the button says when it
 * was last written, if that still holds. What the reader does is the card's
 * own answer, so it never waits on a model.
 */
import type { ReactNode } from 'react';
import type { Summary, SummaryText } from '../../../hub/src/desk/summary-shape.ts';
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import { dock } from '../frame/dock-store.ts';
import { SproutFace } from '../frame/sprout-face.tsx';
import { mentionSource } from '../chat/composer/menu-items.ts';
import { useFrame } from '../lib/frame.ts';
import { get, send } from '../lib/api.ts';
import { SaidWords, useWords } from './sprout-words.tsx';

/** What the item is to its reader, as the panel names it. */
const nounOf = (m: ItemModel): string => (m.goal ? 'goal' : m.epic ? 'epic' : 'item');

/** The summary's button and its panel, which stand apart on the page and share one state; neither where Sprout writes none. */
export interface SummaryParts {
  readonly button: ReactNode;
  readonly panel: ReactNode;
}

/** Each item has a panel of its own, so the page draws this once for each item, by its key. */
export function useSummary(m: ItemModel): SummaryParts {
  const { sprout } = useFrame();
  const url = `${m.api}/summary`;
  const noun = nounOf(m);
  const w = useWords<SummaryText>({
    id: 'summary-in',
    on: sprout.writes,
    moves: m,
    asks: { look: () => get<Summary>(url), press: () => send<Summary>('POST', url), again: (ask) => get<Summary>(`${url}?ask=${encodeURIComponent(ask)}`) },
    moved: `This ${noun} changed since Sprout wrote this`,
    ...(sprout.configured ? { more: () => dock.ask(m.key, mentionSource(m.key)) } : {}),
    children: (said) => (
      <>
        <p className="sz-lead">
          <SaidWords said={said.lead} />
        </p>
        {said.pick ? (
          <p className="sz-pick">
            <SaidWords said={said.pick} />
          </p>
        ) : null}
        <dl>
          <dt>Where it stands</dt>
          <dd>
            <SaidWords said={said.stands} />
          </dd>
          {said.way ? (
            <>
              <dt>In the way</dt>
              <dd>
                <SaidWords said={said.way} />
              </dd>
            </>
          ) : null}
          <dt>What you do</dt>
          <dd dangerouslySetInnerHTML={{ __html: m.card.todo }} />
        </dl>
      </>
    ),
  });
  if (!sprout.writes || w.refused) return { button: null, panel: null };
  return {
    button: (
      <button type="button" className="it-act" aria-expanded={w.at !== 'shut'} title={w.kept ?? `Sprout reads this ${noun} and says it short`} onClick={w.press}>
        <SproutFace state={w.face} size={16} />
        {w.at === 'shut' ? 'Summarize' : w.at === 'writing' ? 'Summarizing' : 'Close summary'}
      </button>
    ),
    panel: w.body ? (
      <section className="sz" aria-label="Summary by Sprout">
        {w.body}
      </section>
    ) : null,
  };
}
