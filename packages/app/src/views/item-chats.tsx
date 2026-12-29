/**
 * The person's own finished chats on this item (VAN-5085, VAN-5087), at the
 * top of its activity: the job each did, when it finished, and the way back
 * to it. It reads the person's own list, so nobody else sees it, and it
 * leaves when the chat does.
 */
import { dayOf, minuteText, atText } from '../../../hub/src/day.ts';
import { MarkTag } from '../chat/list/row-parts.tsx';
import { useConversationList } from '../chat/list/use-list.ts';
import { dock } from '../frame/dock-store.ts';

export function MyChats({ itemKey }: { readonly itemKey: string }) {
  const { conversations } = useConversationList();
  const mine = conversations.filter((c) => c.mark?.key === itemKey && c.mark.works === 'step' && c.mark.finished);
  if (!mine.length) return null;
  return (
    <ul className="item-chats">
      {mine.map((c) => {
        const { tag, approves, finished } = c.mark!;
        const at = finished!.at;
        return (
          <li key={c.id}>
            {tag ? <MarkTag>{tag}</MarkTag> : null}
            <span>{approves === 'design' ? 'You shaped this with Sprout' : 'You worked on this with Sprout'}</span>
            <time dateTime={at}>{dayOf(at) === dayOf() ? minuteText(at) : atText(at)}</time>
            <button type="button" onClick={() => dock.open(c.id)}>
              Open
            </button>
          </li>
        );
      })}
    </ul>
  );
}
