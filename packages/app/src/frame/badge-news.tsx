/**
 * The one card that says a badge was earned (VAN-5102), in the bottom
 * corner. It waits until the person stops typing and is not showing a deck.
 * What came while they are here leaves by itself after a few seconds; what
 * came while they were away stays until they close it. A second badge joins
 * the card that is up, so two never stack. Each badge is told once, on
 * whichever device showed it first: only a card that was in view for a
 * moment tells the hub so.
 */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { BadgeNews, NewsLine } from '../../../hub/src/badges/news.ts';
import { BadgeButton, useSeen } from '../kit/badge-parts.tsx';
import { Icon } from '../kit/icon.tsx';
import { send } from '../lib/api.ts';
import { hearPerson } from '../lib/person-stream.ts';
import { usePref } from '../lib/pref.ts';
import { badgeNews } from './badge-news-store.ts';

/** How long a card for someone who is here stays, and how much longer for each line past the first. */
const STAYS_MS = 7000;
const LINE_MS = 2500;
/** How long since the last key before a card may come up, and how often it looks. */
const QUIET_MS = 3000;
const LOOK_MS = 1000;

const presenting = (): boolean => document.fullscreenElement !== null || document.querySelector('.v-present') !== null;

/** Something worth a card of its own: news about a badge they hold never opens one. */
const worth = (n: BadgeNews): boolean => n.show === 'card' && (n.lines.length > 0 || n.added > 0);

/** What came later, joined to the card that is up. */
function joined(up: BadgeNews | null, n: BadgeNews): BadgeNews {
  if (!up || up.upTo === n.upTo) return n;
  const ids = new Set(n.lines.map((l) => l.art.id));
  const kept = up.lines.filter((l) => !ids.has(l.art.id));
  return { ...n, away: up.away || n.away, added: up.added || n.added, count: n.count + Math.max(0, up.count - (up.lines.length - kept.length)), lines: [...n.lines, ...kept], about: [...n.about, ...up.about.filter((a) => !n.about.some((b) => b.title === a.title))] };
}

const badges = (n: number): string => `${n} ${n === 1 ? 'badge' : 'badges'}`;

function Line({ l }: { readonly l: NewsLine }) {
  return (
    <li>
      <BadgeButton art={l.art} size={l.art.look === 'pin' ? 32 : 41} mark={l.mark} rare={l.rare} />
      <div>
        <p>
          <b>{l.art.name}</b> {l.word}
        </p>
        <p>
          {l.why}
          {l.thing ? (
            <>
              {' '}
              <a href={l.thing.href}>{l.thing.title}</a>
            </>
          ) : null}
        </p>
      </div>
    </li>
  );
}

export function BadgeNewsCard({ me }: { readonly me: string }) {
  const news = useSyncExternalStore(badgeNews.listen, badgeNews.now);
  const [up, setUp] = useState<BadgeNews | null>(null);
  const [held, setHeld] = useState(false);
  const [, setShow] = usePref('badges.show');
  const typed = useRef(0);
  const shown = useRef<string | undefined>(undefined);

  useEffect(() => {
    badgeNews.read();
    const off = hearPerson('badges', badgeNews.read);
    const key = (): void => void (typed.current = Date.now());
    document.addEventListener('keydown', key, true);
    return () => {
      off();
      document.removeEventListener('keydown', key, true);
    };
  }, []);

  // Up once they stop typing, and never over a deck they are showing.
  useEffect(() => {
    if (!news || !worth(news) || shown.current === news.upTo) return;
    const show = (): boolean => {
      if (Date.now() - typed.current < QUIET_MS || presenting()) return false;
      shown.current = news.upTo;
      // Their own page shows them bigger.
      if (document.querySelector('.pf-fresh')) return true;
      setUp((now) => joined(now, news));
      return true;
    };
    if (show()) return;
    const timer = setInterval(() => show() && clearInterval(timer), LOOK_MS);
    return () => clearInterval(timer);
  }, [news]);

  useSeen(up?.upTo, () => void send('POST', '/api/v1/badges/told', { upTo: up?.upTo }).catch(() => undefined));

  const lines = (up?.lines.length ?? 0) + (up?.about.length ?? 0);
  useEffect(() => {
    if (!up || up.away || held) return;
    const timer = setTimeout(() => setUp(null), STAYS_MS + LINE_MS * Math.max(0, lines - 1));
    return () => clearTimeout(timer);
  }, [up, held, lines]);

  if (!up) return null;
  const more = up.count - up.lines.length;
  const page = `/people/${encodeURIComponent(me)}`;
  const close = (): void => setUp(null);
  return (
    <aside className="bn" role="status" aria-label="New badges" onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      {up.away && up.lines.length ? (
        <header>
          <b>While you were away, you earned {badges(up.count)}</b>
          <button type="button" className="ib" aria-label="Close" title="Close" onClick={close}>
            <Icon name="close" size={14} />
          </button>
        </header>
      ) : null}
      {up.lines.length ? (
        <ul>
          {up.lines.map((l) => (
            <Line key={l.art.id} l={l} />
          ))}
        </ul>
      ) : null}
      {more > 0 ? (
        <a className="bn-more" href={page} onClick={close}>
          And {more} more
        </a>
      ) : null}
      {up.lines.length && up.about.length ? (
        <>
          <h3>New about badges you hold</h3>
          <ul>
            {up.about.map((a) => (
              <li key={a.title}>
                <BadgeButton art={a.art} size={41} />
                <div>
                  <p>
                    <b>{a.title}</b>
                  </p>
                  <p>{a.says}</p>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {up.added ? (
        <a className="bn-more" href={`${page}?tab=badges`} onClick={close}>
          {badges(up.added).replace(' ', ' new ')} to go for
        </a>
      ) : null}
      {up.away && up.lines.length ? (
        <footer>
          <a href={page} onClick={close}>
            See them big
          </a>
          <button type="button" title="New badges then show only on your page." onClick={() => (void setShow('page'), close())}>
            Show fewer of these
          </button>
          <a href="/settings/notifications#n-badges" onClick={close}>
            Badge settings
          </a>
        </footer>
      ) : null}
    </aside>
  );
}
