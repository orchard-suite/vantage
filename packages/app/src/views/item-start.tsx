/**
 * What stops an item's start (VAN-0024), as item-start.ts lays it out and
 * the item's one card draws it (VAN-5017): each thing in the order to
 * clear it, numbered, with its act beside it. A record or a question that
 * waits on the reader is answered right here with the one question card;
 * anything else opens where it is done, or only waits. The first act
 * leads. Start is on the card's bar and never waits for the rows here
 * (VAN-3211): a press says what to know first, and the person decides.
 */
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import type { RunRef } from '../../../hub/src/web/item-run.ts';
import { Icon } from '../kit/icon.tsx';
import { ItemQuestion } from './item-question.tsx';

type Start = NonNullable<ItemModel['blockers']>;
type Sheet = NonNullable<ItemModel['run']>;

const Ref = ({ r }: { readonly r: RunRef }) => (r.url ? <a href={r.url}>{r.title}</a> : <span>{r.title}</span>);

/** What a start of an initiative carries, in a sentence: the order that already carries it, why nothing can, or that one start runs its open parts. Start itself is on the card's bar. */
export function Carries({ run }: { readonly run: Sheet }) {
  if (run.carried)
    return (
      <p className="blk-said">
        In order <Ref r={{ ...run.carried, title: `${run.carried.key} (${run.carried.title})` }} />. It starts as that order runs.
      </p>
    );
  if (!run.order) return run.why ? <p className="blk-said">{run.why}</p> : null;
  return <p className="blk-said">{`Start runs its ${run.next.length + run.more} open parts one at a time, in the order below.`}</p>;
}

/** Each thing the item cannot start without, in the order to clear it; the first act that is the reader's own leads. */
export function StartSteps({ s }: { readonly s: Start }) {
  const lead = s.steps.find((x) => x.open && x.yours);
  return (
    <>
      {s.steps.length ? (
        <ol className="blk-steps">
          {s.steps.map((x, i) => (
            <li key={x.id} className={x.wait ? 'wait' : undefined}>
              <span className="blk-n">{i + 1}</span>
              <div className="blk-b">
                <p dangerouslySetInnerHTML={{ __html: x.html }} />
                {x.card ? <ItemQuestion card={x.card} /> : null}
              </div>
              {x.open ? (
                <a className={x === lead ? 'btn sm primary' : 'btn sm'} href={x.open.href}>
                  {x.open.label}
                  <Icon name="right" size={14} />
                </a>
              ) : null}
            </li>
          ))}
        </ol>
      ) : null}
      {s.handout ? <p className="blk-said" dangerouslySetInnerHTML={{ __html: s.handout.html }} /> : null}
    </>
  );
}

/** When it ends, under the card's acts: how long once it starts, or that it can start now with the rows above left, when the reader has a Start to press. */
export const startTime = (s: Start, can: boolean): string => {
  const n = s.steps.length;
  if (n && !can) return `It starts when ${n === 1 ? 'it is' : n === 2 ? 'both are' : `all ${n} are`} done. Then ${s.span} of agent time.`;
  return n ? `You can start it now, or when ${n === 1 ? 'it is' : n === 2 ? 'both are' : `all ${n} are`} done. Then ${s.span} of agent time.` : `Done ${s.span} after it starts.`;
};
