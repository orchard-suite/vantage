/**
 * Summarize with Sprout, one shut line above an item's card
 * (sprout-words.tsx). What the reader does is the card's own answer, so it
 * never waits on a model.
 */
import type { Summary, SummaryText } from '../../../hub/src/desk/summary-shape.ts';
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import { dock } from '../frame/dock-store.ts';
import { mentionSource } from '../chat/composer/menu-items.ts';
import { useFrame } from '../lib/frame.ts';
import { get, send } from '../lib/api.ts';
import { SaidWords, SproutWords } from './sprout-words.tsx';

/** What the item is to its reader, as the panel names it. */
const nounOf = (m: ItemModel): string => (m.goal ? 'goal' : m.epic ? 'epic' : 'item');

export function ItemSummary({ m }: { readonly m: ItemModel }) {
  const { sprout } = useFrame();
  if (!sprout.writes) return null;
  const url = `${m.api}/summary`;
  const noun = nounOf(m);
  return (
    <section className="sz" aria-label="Summary by Sprout">
      {/* Each item has a panel of its own, so no word of one shows on another. */}
      <SproutWords<SummaryText>
        key={m.key}
        id="summary-in"
        moves={m}
        asks={{ look: () => get<Summary>(url), press: () => send<Summary>('POST', url), again: (ask) => get<Summary>(`${url}?ask=${encodeURIComponent(ask)}`) }}
        words={{ shut: 'Summarize with Sprout', writing: 'Summarizing', said: 'Summary', reading: `Sprout is reading this ${noun}`, moved: `This ${noun} changed since Sprout wrote this` }}
        {...(sprout.configured ? { more: () => dock.ask(m.key, mentionSource(m.key)) } : {})}
      >
        {(said) => (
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
        )}
      </SproutWords>
    </section>
  );
}
