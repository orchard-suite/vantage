/**
 * The spaces a person may keep a conversation in: every one they see, save
 * a tracker's mirror and what they hid from their panel. The one they are in
 * comes first, then the ones their conversations are in, in the list's own
 * order, then the rest as the panel names them.
 */
import { useMemo } from 'react';
import type { ConversationSummary } from '../../../../hub/src/sprout/contract.ts';
import type { FrameModel } from '../../../../hub/src/web/frame-model.ts';
import { isHidden } from '../../../../hub/src/web/shell-groups.ts';
import { useFrame } from '../../lib/frame.ts';

/** A space as a list names it. */
export interface ChatSpace {
  readonly slug: string;
  readonly name: string;
}

export function chatSpaces(frame: Pick<FrameModel, 'workspaces' | 'shell'>, used: readonly string[] = [], current?: string): readonly ChatSpace[] {
  const { spaces, prefs } = frame.shell;
  const rank = (slug: string): number => (slug === current ? -1 : used.includes(slug) ? used.indexOf(slug) : used.length);
  return frame.workspaces
    .filter((w) => w.slug === current || (!w.mirror && !isHidden(w.slug, spaces[w.slug], prefs['spaces.hidden'])))
    .map(({ slug, name }) => ({ slug, name }))
    .sort((a, b) => rank(a.slug) - rank(b.slug));
}

/** The spaces conversations are in: those the person placed, in their order, then the rest by the latest word in each. */
export function spacesInUse(conversations: readonly ConversationSummary[], placed: readonly string[]): readonly string[] {
  const latest = new Map<string, string>();
  for (const c of conversations) {
    const at = c.sentAt ?? c.createdAt;
    if (c.space && at > (latest.get(c.space.slug) ?? '')) latest.set(c.space.slug, at);
  }
  return [...placed.filter((s) => latest.has(s)), ...[...latest].filter(([s]) => !placed.includes(s)).sort((a, b) => b[1].localeCompare(a[1])).map(([s]) => s)];
}

/** One space by its slug, when the person still sees it. */
export function useChatSpace(slug: string | undefined): ChatSpace | undefined {
  const { workspaces } = useFrame();
  return useMemo(() => {
    const at = slug === undefined ? undefined : workspaces.find((w) => w.slug === slug);
    return at && { slug: at.slug, name: at.name };
  }, [workspaces, slug]);
}

/** Whether the words name a space: each word sits somewhere in its name. */
export const namesSpace = (space: ChatSpace, typed: string): boolean => {
  const name = space.name.toLowerCase();
  return typed.toLowerCase().split(/\s+/).every((word) => name.includes(word));
};
