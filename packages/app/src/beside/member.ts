/**
 * The app beside the panel (VAN-5030), as its messages say it: who it is,
 * the page the person is on there, and what it is asked to do. The line
 * itself is the suite's (`PanelEnd`), which hears only the apps the hub
 * names.
 */
import { useSyncExternalStore } from 'react';
import { PanelEnd, type MemberMessage, type PageRef } from '@orchard-suite/ui/sprout';
import { BESIDE_MEMBERS } from '../../../hub/src/web/app-paths.ts';

export interface MemberState {
  /** The app's name, once it has said hello. */
  readonly app: string | undefined;
  /** The page the person is on there; none where the app tells Sprout nothing. */
  readonly page: PageRef | null;
}

const NOBODY: MemberState = { app: undefined, page: null };

export class Member {
  private state = NOBODY;
  private readonly heard = new Set<() => void>();
  readonly stop: () => void;

  constructor(
    private readonly end: PanelEnd,
    /** Hears each message after the state has taken it in. */
    asked: (m: MemberMessage) => void,
  ) {
    this.stop = end.hear((m) => {
      if (m.kind === 'hello') this.set({ app: m.app, page: m.page });
      if (m.kind === 'page') this.set({ ...this.state, page: m.page });
      asked(m);
    });
  }

  get = (): MemberState => this.state;
  subscribe = (fn: () => void): (() => void) => {
    this.heard.add(fn);
    return () => this.heard.delete(fn);
  };
  private set(next: MemberState): void {
    this.state = next;
    for (const fn of this.heard) fn();
  }

  /** The page as a message carries it; its selected words go with that one message. */
  read = (): PageRef | undefined => {
    const page = this.state.page ?? undefined;
    if (page?.selected) this.tell({ kind: 'took' });
    return page;
  };
  /** Runs an act of Sprout's on the page; the app does it only when the page offers it. */
  act = (input: unknown): void => {
    const offered = this.state.page?.acts?.find((a) => a.act === (input as { act?: unknown } | null)?.act);
    const target = (input as { target?: unknown } | null)?.target;
    if (offered && typeof target === 'string') this.tell({ kind: 'act', act: offered.act, target });
  };
  tell: PanelEnd['tell'] = (m) => this.end.tell(m);
  /** Whether an address is one of the app's own. */
  owns = (url: URL): boolean => url.origin === this.end.origin;
}

export function useMember(member: Member): MemberState {
  return useSyncExternalStore(member.subscribe, member.get, member.get);
}

/** The apps the hub lets the panel stand beside, as its page says them. */
export function membersNamed(doc: Document = document): readonly string[] {
  const list: unknown = JSON.parse(doc.getElementById(BESIDE_MEMBERS)?.textContent ?? '[]');
  return Array.isArray(list) ? list.filter((o) => typeof o === 'string') : [];
}
