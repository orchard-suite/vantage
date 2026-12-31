/**
 * What the app outside asks of the panel, done to the dock and the page
 * (VAN-5030): open or shut, light or dark, a thing to ask about, words for
 * the message box, and the full screen. And the other way, a dock the
 * person closes from inside closes the app's panel.
 */
import type { MemberMessage } from '@orchard-suite/ui/sprout';
import { fullAddress } from '../frame/dock.tsx';
import { dock, type DockStore } from '../frame/dock-store.ts';
import { tellWindow } from '../lib/window-width.ts';
import type { Member } from './member.ts';

export function doAsk(m: MemberMessage, member: Member, from: DockStore): void {
  switch (m.kind) {
    case 'hello':
      look(m.look);
      tellWindow(m.width);
      return shown(m.shown, from);
    case 'look':
      return look(m.look);
    case 'width':
      return tellWindow(m.width);
    case 'shown':
      return shown(m.shown, from);
    case 'ask':
      if (m.words) return from.ask(m.about, m.words);
      return m.about === undefined ? from.open() : from.openOn(m.about);
    case 'full':
      return goFullFrom(member, from.get().conversation, undefined);
    case 'page':
      return;
  }
}

/** Leaves the app for Sprout's own page. The hub's tab storage holds the way back: this page of the app, and its panel. */
export function goFullFrom(member: Member, conversation: string | null, today: string | undefined): void {
  const back = member.get().page?.href;
  if (back) dock.full(conversation, back);
  member.tell({ kind: 'full', href: new URL(fullAddress(conversation, today), location.href).href });
}

const look = (l: 'light' | 'dark'): void => document.documentElement.setAttribute('data-theme', l);

function shown(on: boolean, from: DockStore): void {
  if (on) from.open();
  else from.close();
}

/** Tells the app when the person closes the dock from inside. */
export function closesWith(from: DockStore, member: Member): () => void {
  let was = from.get().open;
  return from.subscribe(() => {
    const now = from.get().open;
    if (was && !now) member.tell({ kind: 'close' });
    was = now;
  });
}
