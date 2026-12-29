/**
 * The person's one conversation on a thing (VAN-5021 point 7), as the dock
 * and the full-screen view name it before its first message: `about:` and
 * the thing's address. The hub says its name, and the conversation once
 * there is one, which the view then shows by its own id.
 */
import { useQuery } from '@tanstack/react-query';
import { SPROUT_ABOUT_API, type AskedChat } from '../../../hub/src/sprout/thing-chat-shape.ts';
import { get } from '../lib/api.ts';

const ABOUT = 'about:';

/** The conversation on the thing at an address; a part of a thing is the thing. */
export const chatAbout = (address: string): string => `${ABOUT}${address.split('#', 1)[0]}`;

/** The address of the thing a conversation not yet begun is on; none for any other. */
export const aboutOf = (conversation: string | null): string | undefined => (conversation?.startsWith(ABOUT) ? conversation.slice(ABOUT.length) : undefined);

export interface ThingChat extends AskedChat {
  readonly address: string;
  /** The hub has not answered yet. */
  readonly loading: boolean;
  /** The hub answered that the address keeps no conversation of its own. */
  readonly none: boolean;
}

/** What the hub says of the thing asked about, read anew each time one is opened. */
export function useThingChat(address: string | undefined): ThingChat | undefined {
  const { data, isPending } = useQuery({
    queryKey: ['sprout-about', address],
    queryFn: ({ signal }) => get<AskedChat>(`${SPROUT_ABOUT_API}?address=${encodeURIComponent(address!)}`, signal),
    enabled: address !== undefined,
    gcTime: 0,
  });
  return address === undefined ? undefined : { address, loading: isPending, none: data !== undefined && data.title === undefined, ...data };
}
