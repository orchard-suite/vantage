/**
 * Sprout's words on one thing, shut until a press. Words that are still true
 * show at once, and else Sprout writes them (desk/kept-words.ts) while the
 * panel waits. They start shut on every thing, and say when they were last
 * written, if that still holds. When the thing moves under open words the
 * panel says so and changes no word by itself. `useWords` holds all of that;
 * the page places what it draws: a line of its own (SproutWords), or a
 * button and a panel that stand apart (item-summary.tsx).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Said, Words } from '../../../hub/src/desk/summary-shape.ts';
import { dayOf, nearDay } from '../../../hub/src/day.ts';
import { SproutFace } from '../frame/sprout-face.tsx';
import { Refused } from '../lib/api.ts';

/** How often the panel asks whether the words are there, and how many times before it stops. */
const LOOK_MS = 1_000;
const LOOKS = 150;
/** How long the line waits before it asks if its words still hold: a page that moves many times at once asks once. */
const SETTLE_MS = 1_500;

const NOT_WRITTEN = 'Sprout could not write this. Nothing on the page changed.';

type Panel<T> =
  | { readonly at: 'shut' }
  | { readonly at: 'writing' }
  | { readonly at: 'said'; readonly said: T; readonly when: string; /** Written on this press, not kept from before. */ readonly fresh: boolean; readonly moved: boolean }
  | { readonly at: 'failed'; readonly why: string };

/** Where the words come from. Only a press may have them written. */
export interface Asks<T> {
  /** What the hub keeps that still holds, with no model call. */
  readonly look: () => Promise<Words<T>>;
  readonly press: () => Promise<Words<T>>;
  /** How one write stands. */
  readonly again: (ask: string) => Promise<Words<T>>;
}

/** What a page gives the words it shows. */
export interface WordsOf<T> {
  /** Moves each time the page reads its thing again, so the hub is asked whether the words still hold. */
  readonly moves: unknown;
  readonly asks: Asks<T>;
  /** Said when the thing changed under open words. */
  readonly moved: string;
  /** Said after words just written: where the page itself says it. */
  readonly after?: string;
  readonly more?: () => void;
  readonly children: (said: T) => ReactNode;
}

/** The words as they stand, for a page to place. */
export interface WordsNow {
  readonly at: 'shut' | 'writing' | 'said' | 'failed';
  readonly face: 'working' | 'failed' | 'opened';
  /** When words that still hold were written, while they are shut. */
  readonly kept?: string;
  /** The hub shows this reader no words here. */
  readonly refused: boolean;
  readonly press: () => void;
  /** What is open, and null while shut. */
  readonly body: ReactNode;
}

/** What a line of its own says as it stands. */
export interface LineWords {
  readonly shut: string;
  readonly writing: string;
  readonly said: string;
  /** What Sprout does while it writes. */
  readonly reading: string;
}

/** The day it was written, inside a sentence: today, yesterday, on Sun, Dec 27. */
const dayWords = (at: string): string => {
  const day = nearDay(dayOf(at));
  return /^(today|yesterday)$/.test(day) ? day : `on ${day}`;
};

/** Words with the other work they name, each as a link. */
export function SaidWords({ said }: { readonly said: Said }) {
  return said.map((x, i) =>
    typeof x === 'string' ? (
      x
    ) : (
      <a key={i} href={x.url}>
        {x.title}
      </a>
    ),
  );
}

/** `on` is whether Sprout writes here at all; off, nothing is asked. */
export function useWords<T>({ id, on, moves, asks, moved, after, more, children }: WordsOf<T> & { readonly id: string; readonly on: boolean }): WordsNow {
  const [panel, setPanel] = useState<Panel<T>>({ at: 'shut' });
  const [kept, setKept] = useState<string | undefined>(undefined);
  const [refused, setRefused] = useState(false);
  const [copied, setCopied] = useState(false);
  const drawn = useRef<HTMLDivElement>(null);
  const calls = useRef(asks);
  calls.current = asks;
  // Only the newest press may change the panel: one that was shut or pressed again since is dropped.
  const turn = useRef(0);
  useEffect(() => () => void turn.current++, []);
  const open = panel.at !== 'shut';

  // Each time the page reads its thing again, the hub says whether the words still hold. A failure to ask says nothing, but a reader the hub refuses has no line.
  const at = panel.at;
  const when = panel.at === 'said' ? panel.when : undefined;
  useEffect(() => {
    if (!on || (at !== 'shut' && at !== 'said')) return;
    let live = true;
    const wait = setTimeout(() => {
      void calls.current
        .look()
        .then((s) => {
          if (!live) return;
          setKept(s.at);
          if (when !== undefined) setPanel((p) => (p.at === 'said' && p.when === when && p.moved !== (s.at !== when) ? { ...p, moved: s.at !== when } : p));
        })
        .catch((e: unknown) => {
          if (live && at === 'shut' && e instanceof Refused && e.status === 403) setRefused(true);
        });
    }, SETTLE_MS);
    return () => {
      live = false;
      clearTimeout(wait);
    };
  }, [on, moves, at, when]);

  const ask = async (): Promise<void> => {
    const mine = ++turn.current;
    const show = (p: Panel<T>): void => {
      if (turn.current === mine) setPanel(p);
    };
    show({ at: 'writing' });
    try {
      let s = await calls.current.press();
      const fresh = s.ask !== undefined;
      for (let i = 0; s.ask && i < LOOKS && turn.current === mine; i++) {
        await new Promise((r) => setTimeout(r, LOOK_MS));
        s = await calls.current.again(s.ask);
      }
      if (s.said && s.at) show({ at: 'said', said: s.said, when: s.at, fresh, moved: false });
      else show({ at: 'failed', why: NOT_WRITTEN });
    } catch (e) {
      show({ at: 'failed', why: e instanceof Error ? e.message : NOT_WRITTEN });
    }
  };
  const press = (): void => {
    if (!open) return void ask();
    turn.current++;
    setPanel({ at: 'shut' });
  };
  const copy = (): void => {
    const rows = [...(drawn.current?.querySelectorAll('.sz-lead,.sz-pick,dt,dd') ?? [])];
    const text = rows.map((x) => (x.tagName === 'DT' ? `${x.textContent}: ` : `${x.textContent}\n`)).join('').trim();
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1_600);
    });
  };

  const body = open ? (
    <div className="sz-in" id={id} ref={drawn} aria-live="polite" aria-busy={panel.at === 'writing'}>
      {panel.at === 'writing' ? (
        <div className="sz-bars" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </div>
      ) : panel.at === 'failed' ? (
        <div className="sz-foot">
          <span>{panel.why}</span>
          <button type="button" className="btn sm" onClick={() => void ask()}>
            Try again
          </button>
        </div>
      ) : (
        <>
          {children(panel.said)}
          <div className="sz-foot">
            <span>{panel.moved ? moved : `${panel.fresh ? 'Written by Sprout just now' : `Written by Sprout ${dayWords(panel.when)}. Nothing has changed since.`}${after ? `${panel.fresh ? '.' : ''} ${after}` : ''}`}</span>
            {panel.moved ? (
              <button type="button" className="btn sm" onClick={() => void ask()}>
                Write it again
              </button>
            ) : null}
            <button type="button" className="btn sm ghost" onClick={copy}>
              {copied ? 'Copied' : 'Copy'}
            </button>
            {more ? (
              <button type="button" className="btn sm ghost" onClick={more}>
                Ask Sprout more
              </button>
            ) : null}
          </div>
        </>
      )}
    </div>
  ) : null;
  return {
    at,
    face: at === 'writing' ? 'working' : at === 'failed' ? 'failed' : 'opened',
    ...(at === 'shut' && kept ? { kept: `Written ${dayWords(kept)}. Nothing has changed since.` } : {}),
    refused,
    press,
    body,
  };
}

/** The words on a line of their own, shut, with what they open on under it. The page gives the card it sits in. */
export function SproutWords<T>({ id, line, ...of }: WordsOf<T> & { readonly id: string; readonly line: LineWords }) {
  const w = useWords<T>({ id, on: true, ...of });
  if (w.refused) return null;
  const note = w.at === 'writing' ? line.reading : w.kept;
  return (
    <>
      <button type="button" className="sz-b" aria-expanded={w.at !== 'shut'} aria-controls={id} onClick={w.press}>
        <SproutFace state={w.face} />
        <span>{w.at === 'shut' ? line.shut : w.at === 'writing' ? line.writing : line.said}</span>
        {note ? <small>{note}</small> : null}
        <i className="fo-caret" aria-hidden="true" />
      </button>
      {w.body}
    </>
  );
}
