// upstream: t3code thread.new@9133a6ed9d5a6e6481f7f9ede2f1505c2a3272b6
/**
 * What stands over the new chat's message box: its heading in the middle of
 * the page, which names the space it is kept in, or what its host offers to start from (starters.tsx), which is
 * tall, so it and the box share the page's height and scroll when short.
 */
import type { DraftStore } from '../composer/draft-store.ts';
import { NewChatHeading, NewChatSpaceLine } from '../start/space-heading.tsx';
import type { NewChatPlace } from '../start/use-new-chat-space.ts';
import { StartersCard, type Starters } from './starters.tsx';

/** What a host offers: starters, or `reading` while it still learns which, when nothing is drawn. */
export type NewChatOffer = Starters | 'reading' | undefined;

const HERO = 'pointer-events-none outline-none absolute inset-0 z-20 flex flex-col before:basis-[max(0px,calc(50%-5rem))] *:shrink-0 [@media(max-height:34rem)]:before:basis-[max(0px,calc(100%-12rem))]';
const HERO_STARTERS = 'pointer-events-none outline-none absolute inset-0 z-20 flex flex-col overflow-y-auto py-3 before:flex-1 after:flex-1 *:shrink-0';

const offers = (offer: NewChatOffer): offer is Starters => offer !== undefined && offer !== 'reading';

/** Where the new chat's box stands on the page. */
export const heroOf = (offer: NewChatOffer): string => (offers(offer) ? HERO_STARTERS : HERO);

export function NewChatHeadline({ offer, place, draftKey, drafts, onPicked, transitionName }: { readonly offer?: NewChatOffer; readonly place?: NewChatPlace | undefined; readonly draftKey: string; readonly drafts: DraftStore; readonly onPicked: () => void; readonly transitionName?: string | undefined }) {
  if (offer === 'reading') return null;
  const style = transitionName ? { viewTransitionName: transitionName } : undefined;
  if (offers(offer))
    return (
      <div className="pb-4" style={style}>
        <StartersCard starters={offer} draftKey={draftKey} drafts={drafts} onPicked={onPicked} />
        {place ? <NewChatSpaceLine place={place} /> : null}
      </div>
    );
  return (
    <div className="absolute inset-x-0 bottom-full">
      <div className="pb-4" style={style}>
        <NewChatHeading place={place} />
      </div>
    </div>
  );
}
