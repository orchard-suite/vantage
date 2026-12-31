/**
 * What a page and the top bar tell each other (VAN-5067). On a phone the
 * bar says the page's name, so the page's header does not say it again: it
 * draws its mark, its picker, and its main act in the bar, and what the page
 * explains opens from the bar's question mark. The bar keeps the places for
 * them; the open page fills them.
 */
import { useLayoutEffect, useSyncExternalStore, type ReactNode } from 'react';

interface Bar {
  /** Before the name: the page's mark. */
  readonly lead: HTMLElement | null;
  /** After the name: the count and the picker of a page that is one of a list. */
  readonly tail: HTMLElement | null;
  /** The page's main act, as an icon. */
  readonly acts: HTMLElement | null;
  /** The last step of the breadcrumb, which is the name the bar shows. */
  readonly step: string | undefined;
  /** The name an open page gives itself in place of the step. */
  readonly name: ReactNode;
  /** The words that explain the open page. */
  readonly about: ReactNode;
}

const NONE: Bar = { lead: null, tail: null, acts: null, step: undefined, name: undefined, about: undefined };
let bar = NONE;
const seen = new Set<() => void>();

function set(part: Partial<Bar>): void {
  if (Object.entries(part).every(([k, v]) => bar[k as keyof Bar] === v)) return;
  bar = { ...bar, ...part };
  for (const tell of seen) tell();
}

const watch = (tell: () => void): (() => void) => {
  seen.add(tell);
  return () => seen.delete(tell);
};

/** One part of the bar, so what reads one is not drawn again for another. */
export const useBar = <K extends keyof Bar>(part: K): Bar[K] => useSyncExternalStore(watch, () => bar[part], () => NONE[part]);

export const setLead = (lead: HTMLElement | null): void => set({ lead });
export const setTail = (tail: HTMLElement | null): void => set({ tail });
export const setActs = (acts: HTMLElement | null): void => set({ acts });

/** The bar says the step it ends on. */
export function useBarStep(step: string | undefined): void {
  useLayoutEffect(() => set({ step }), [step]);
}

/** The open page's own name in the bar, while the page is drawn. */
export function useBarName(name: string | undefined): void {
  useLayoutEffect(() => {
    if (name === undefined) return;
    set({ name });
    return () => set({ name: undefined });
  }, [name]);
}

/** The words that explain the open page, for the guide beside it. */
export function useBarAbout(about: ReactNode): void {
  useLayoutEffect(() => {
    set({ about });
  });
  useLayoutEffect(() => () => set({ about: undefined }), []);
}

const PHONE = '(max-width: 640px)';
const query = typeof window === 'undefined' ? undefined : window.matchMedia?.(PHONE);
const watchWidth = (tell: () => void): (() => void) => {
  query?.addEventListener('change', tell);
  return () => query?.removeEventListener('change', tell);
};

/** Whether the window is a phone's, where the frame has no rail and the bar holds the page's name. */
export const usePhone = (): boolean => useSyncExternalStore(watchWidth, () => query?.matches ?? false, () => false);
