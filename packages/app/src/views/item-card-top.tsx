/** The first line of a question's card: its name, and at the end what else a reader may do with it there, such as Snooze. */
import type { ReactNode } from 'react';
import type { AskCard } from '../../../hub/src/tracking/questions.ts';
import type { Asked } from '../../../hub/src/web/item-acts.ts';
import { opensWith } from '../../../hub/src/tracking/card-box.ts';
import { PlaceWords } from './ask-words.tsx';

/** A card a question sits in: it is the frame, and what it says of the question in its own words is not said again. */
export type Host = Asked & { readonly title?: boolean };

export function CardTop({ act, children }: { readonly act?: ReactNode; readonly children: ReactNode }) {
  return act ? (
    <div className="iq-top">
      <div>{children}</div>
      {act}
    </div>
  ) : (
    children
  );
}

/** The head of a card that is read whole: its title and its opening, less what the card it sits in says already. */
export function CardHead({ card, act, host }: { readonly card: AskCard; readonly act?: ReactNode; readonly host?: Host | undefined }) {
  const opening = host?.why ? card.before : opensWith(card);
  if (host?.title && !opening && !act) return null;
  return (
    <div className="iq-head">
      <CardTop act={act}>{host?.title ? null : <h2 className="iq-h">{card.header}</h2>}</CardTop>
      {opening ? (
        <p className="iq-why">
          <PlaceWords text={opening} />
        </p>
      ) : null}
    </div>
  );
}
