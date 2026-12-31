/**
 * Summarize, at the end of the line over an item's title. The press opens
 * the summary above the card: words that are still true show at once, and
 * else Sprout writes them (desk/summary.ts) while the panel waits. It
 * starts shut on every item, and its button says when it was last written,
 * if that still holds. What the reader does is the card's own answer, so it
 * never waits on a model. When the item moves under an open summary the panel says so and changes
 * no word by itself.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Said, Summary, SummaryText } from '../../../hub/src/desk/summary-shape.ts';
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import { dayOf, nearDay } from '../../../hub/src/day.ts';
import { dock } from '../frame/dock-store.ts';
import { SproutFace } from '../frame/sprout-face.tsx';
import { mentionSource } from '../chat/composer/menu-items.ts';
import { useFrame } from '../lib/frame.ts';
import { get, send } from '../lib/api.ts';

/** How often the panel asks whether the words are there, and how many times before it stops. */
const LOOK_MS = 1_000;
const LOOKS = 150;
/** How long the line waits before it asks if its words still hold: a page that moves many times at once asks once. */
const SETTLE_MS = 1_500;

const NOT_WRITTEN = 'Sprout could not write this. Nothing on the page changed.';

type Panel =
  | { readonly at: 'shut' }
  | { readonly at: 'writing' }
  | { readonly at: 'said'; readonly said: SummaryText; readonly when: string; /** Written on this press, not kept from before. */ readonly fresh: boolean; readonly moved: boolean }
  | { readonly at: 'failed'; readonly why: string };

/** The day it was written, inside a sentence: today, yesterday, on Sun, Dec 27. */
const dayWords = (at: string): string => {
  const day = nearDay(dayOf(at));
  return /^(today|yesterday)$/.test(day) ? day : `on ${day}`;
};

function Words({ said }: { readonly said: Said }) {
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

/** What the item is to its reader, as the panel names it. */
const nounOf = (m: ItemModel): string => (m.goal ? 'goal' : m.epic ? 'epic' : 'item');

/** The summary's button and its panel, which stand apart on the page and share one state; neither where Sprout writes none. */
export interface SummaryParts {
  readonly button: ReactNode;
  readonly panel: ReactNode;
}

/** Each item has a panel of its own, so the page draws this once for each item, by its key. */
export function useSummary(m: ItemModel): SummaryParts {
  const { sprout } = useFrame();
  const writes = sprout.writes;
  const asks = sprout.configured;
  const url = `${m.api}/summary`;
  const noun = nounOf(m);
  const [panel, setPanel] = useState<Panel>({ at: 'shut' });
  const [kept, setKept] = useState<string | undefined>(undefined);
  const [copied, setCopied] = useState(false);
  const words = useRef<HTMLDivElement>(null);
  // Only the newest press may change the panel: one that was shut or pressed again since is dropped.
  const turn = useRef(0);
  useEffect(() => () => void turn.current++, []);
  const open = panel.at !== 'shut';

  // Each time the page reads its item again, the hub says whether the words still hold. A failure to ask says nothing.
  const at = panel.at;
  const when = panel.at === 'said' ? panel.when : undefined;
  useEffect(() => {
    if (!writes || (at !== 'shut' && at !== 'said')) return;
    let live = true;
    const wait = setTimeout(() => {
      void get<Summary>(url)
        .then((s) => {
          if (!live) return;
          setKept(s.at);
          if (when !== undefined) setPanel((p) => (p.at === 'said' && p.when === when && p.moved !== (s.at !== when) ? { ...p, moved: s.at !== when } : p));
        })
        .catch(() => undefined);
    }, SETTLE_MS);
    return () => {
      live = false;
      clearTimeout(wait);
    };
  }, [m, url, at, when, writes]);

  const ask = async (): Promise<void> => {
    const mine = ++turn.current;
    const show = (p: Panel): void => {
      if (turn.current === mine) setPanel(p);
    };
    show({ at: 'writing' });
    try {
      let s = await send<Summary>('POST', url);
      const fresh = s.ask !== undefined;
      for (let i = 0; s.ask && i < LOOKS && turn.current === mine; i++) {
        await new Promise((r) => setTimeout(r, LOOK_MS));
        s = await get<Summary>(`${url}?ask=${encodeURIComponent(s.ask)}`);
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
    const rows = [...(words.current?.querySelectorAll('.sz-lead,.sz-pick,dt,dd') ?? [])];
    const text = rows.map((x) => (x.tagName === 'DT' ? `${x.textContent}: ` : `${x.textContent}\n`)).join('').trim();
    void navigator.clipboard?.writeText(text).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1_600);
    });
  };

  if (!writes) return { button: null, panel: null };
  const note = panel.at === 'shut' && kept ? `Written ${dayWords(kept)}. Nothing has changed since.` : `Sprout reads this ${noun} and says it short`;
  const button = (
    <button type="button" className="it-act" aria-expanded={open} title={note} onClick={press}>
      <SproutFace state={panel.at === 'writing' ? 'working' : panel.at === 'failed' ? 'failed' : 'opened'} size={16} />
      {panel.at === 'shut' ? 'Summarize' : panel.at === 'writing' ? 'Summarizing' : 'Close summary'}
    </button>
  );
  const shown = open ? (
    <section className="sz" aria-label="Summary by Sprout">
        <div className="sz-in" ref={words} aria-live="polite" aria-busy={panel.at === 'writing'}>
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
              <p className="sz-lead">
                <Words said={panel.said.lead} />
              </p>
              {panel.said.pick ? (
                <p className="sz-pick">
                  <Words said={panel.said.pick} />
                </p>
              ) : null}
              <dl>
                <dt>Where it stands</dt>
                <dd>
                  <Words said={panel.said.stands} />
                </dd>
                {panel.said.way ? (
                  <>
                    <dt>In the way</dt>
                    <dd>
                      <Words said={panel.said.way} />
                    </dd>
                  </>
                ) : null}
                <dt>What you do</dt>
                <dd dangerouslySetInnerHTML={{ __html: m.card.todo }} />
              </dl>
              <div className="sz-foot">
                <span>{panel.moved ? `This ${noun} changed since Sprout wrote this` : panel.fresh ? 'Written by Sprout just now' : `Written by Sprout ${dayWords(panel.when)}. Nothing has changed since.`}</span>
                {panel.moved ? (
                  <button type="button" className="btn sm" onClick={() => void ask()}>
                    Write it again
                  </button>
                ) : null}
                <button type="button" className="btn sm ghost" onClick={copy}>
                  {copied ? 'Copied' : 'Copy'}
                </button>
                {asks ? (
                  <button type="button" className="btn sm ghost" onClick={() => dock.ask(m.key, mentionSource(m.key))}>
                    Ask Sprout more
                  </button>
                ) : null}
              </div>
            </>
          )}
        </div>
    </section>
  ) : null;
  return { button, panel: shown };
}
