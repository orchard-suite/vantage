/**
 * What pages do with badges (VAN-5102): the button that takes a person to
 * where a badge begins, the card that offers prestige, the chips over a
 * list of badges, and the note that a person looked at their own.
 */
import { useEffect } from 'react';
import type { Start } from '../../../hub/src/badges/firsts.ts';
import type { FirstRow, PrestigeOffer } from '../../../hub/src/badges/progress.ts';
import type { BadgeArt as Art, ShownBadge, ToldBadge } from '../../../hub/src/badges/shown.ts';
import { dock } from '../frame/dock-store.ts';
import { send } from '../lib/api.ts';
import { useWrite } from '../lib/write.ts';
import { AnyBadge, BadgeArt, isOf } from './badge.tsx';
import { WriteError } from './controls.tsx';

/** How long a page must be in view before what it shows counts as seen. */
export const SEEN_MS = 2000;

/** Runs `then` once, after the page was in view for a moment; a page in a tab nobody looks at waits. */
export function useSeen(key: string | undefined, then: () => void): void {
  useEffect(() => {
    if (key === undefined) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = (): void => {
      clearTimeout(timer);
      if (document.visibilityState !== 'visible') return;
      timer = setTimeout(() => {
        document.removeEventListener('visibilitychange', look);
        then();
      }, SEEN_MS);
    };
    document.addEventListener('visibilitychange', look);
    look();
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', look);
    };
    // Once for each page read, whatever is drawn again around it.
  }, [key]);
}

/** Hears that the person looked at their badges, wherever that was. */
const LOOKED = 'vantage:badges-looked';
export const onLooked = (heard: () => void): (() => void) => {
  addEventListener(LOOKED, heard);
  return () => removeEventListener(LOOKED, heard);
};

/** Tells the hub the person looked at their own badges, as they were when the page was read. */
export function useLooked(readAt: string | undefined): void {
  useSeen(readAt, () => {
    send('POST', '/api/v1/badges/looked', { upTo: readAt }).then(
      () => dispatchEvent(new Event(LOOKED)),
      () => undefined,
    );
  });
}

/** A badge that opens its card when it is pressed, for a phone and a keyboard; the pointer opens it by resting there. */
export function BadgeButton(p: Omit<Parameters<typeof AnyBadge>[0], 'label'>) {
  return (
    <button type="button" className="bd-open" aria-haspopup="dialog" aria-label={`About ${p.art.name}`} {...isOf(p.art)}>
      <AnyBadge {...p} />
    </button>
  );
}

/** What a badge says beside its picture: its name, how far it was climbed, and what it is for. */
export const BadgeWords = ({ b }: { readonly b: Pick<ToldBadge, 'name' | 'does'> & { readonly line?: string } }) => (
  <>
    <b>{b.name}</b>
    {b.line && b.line !== b.does ? <span className="bd-line">{b.line}</span> : null}
    <span className="bd-does">{b.does}</span>
  </>
);

/** Where a badge or a first begins: a page, or words put in the chief of staff's box for the person to send. */
export function StartButton({ start, className = 'btn sm' }: { readonly start: Start; readonly className?: string }) {
  if ('ask' in start)
    return (
      <button type="button" className={className} title={`Puts this in your chief of staff's box, for you to send: ${start.ask}`} onClick={() => dock.toChief(start.ask)}>
        Open the talk
      </button>
    );
  return (
    <a className={className} href={start.at}>
      {start.says}
    </a>
  );
}

/** The firsts a page of the guide teaches, at its end: what to try, and the ones done. */
export function PageFirsts({ list }: { readonly list: readonly FirstRow[] }) {
  return (
    <ul className="bp-first" aria-label="Try it">
      {list.map((f) => (
        <li key={f.art.id}>
          <BadgeButton art={f.art} size={34} />
          <span>
            <b>{f.art.name}</b>
            <small>{f.does}</small>
          </span>
          {f.art.level ? <em>You have this one</em> : 'ask' in f.start || !f.start.at.startsWith('/help/') ? <StartButton start={f.start} /> : null}
        </li>
      ))}
    </ul>
  );
}

const n = (x: number): string => x.toLocaleString('en-US');

/** Gold is reached: press prestige, or stay. Nothing is lost either way, and only the person presses. */
export function PrestigeCard({ art, does, mark, offer, onStay }: { readonly art: Art; readonly does: string; readonly mark?: ShownBadge['mark']; readonly offer: PrestigeOffer; readonly onStay?: () => void }) {
  const w = useWrite();
  const passed = offer.count >= offer.next;
  return (
    <div className="bp-prestige">
      <BadgeArt art={art} size={115} mark={mark} />
      <div>
        <h3>You hold gold in {art.name}</h3>
        <p className="q">{does}</p>
        <p>
          Your count is {n(offer.count)}. Gold was at {n(offer.gold)}. The next gold is at {n(offer.next)}
          {passed ? ', and you have passed that one too' : ''}.
        </p>
        <p className="q">Prestige gives you a star and starts you at bronze. Your count stays, and this gold stays in the badge's history.</p>
        <div className="bp-acts">
          <button type="button" className="btn primary" disabled={w.busy} onClick={() => void w.run('POST', `/api/v1/badges/${encodeURIComponent(art.id)}/prestige`, { round: offer.round })}>
            Prestige
          </button>
          {onStay ? (
            <button type="button" className="btn" onClick={onStay}>
              Stay at gold
            </button>
          ) : null}
        </div>
        <WriteError text={w.error} />
      </div>
    </div>
  );
}

/** One pick of a few, over a list. */
export function Chips<T extends string>({ label, options, on, pick }: { readonly label: string; readonly options: readonly (readonly [T, string])[]; readonly on: T; readonly pick: (v: T) => void }) {
  return (
    <div className="bp-chips" role="group" aria-label={label}>
      {options.map(([v, words]) => (
        <button key={v} type="button" aria-pressed={v === on} onClick={() => pick(v)}>
          {words}
        </button>
      ))}
    </div>
  );
}
