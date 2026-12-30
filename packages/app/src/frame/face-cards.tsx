/**
 * The card over a face, and the page a press on it opens (VAN-5102). Every
 * face and name of a person says whose it is (kit/marks.tsx); one listener
 * for the whole page hears the pointer rest on one, and the press. A face
 * inside a button or a link keeps what that does.
 */
import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import type { PersonCard } from '../../../hub/src/people/profile.ts';
import { userWho } from '../../../hub/src/auth/address.ts';
import { BadgeButton } from '../kit/badge-parts.tsx';
import { PersonFace } from '../kit/marks.tsx';
import { PRESSED, useRestCard } from '../kit/rest-card.ts';
import { get } from '../lib/api.ts';
import { navigate } from '../lib/router.ts';

const faceOf = (t: EventTarget | null): HTMLElement | null => (t as Element | null)?.closest?.<HTMLElement>('[data-who]') ?? null;
const hrefOf = (who: string): string => `/people/${encodeURIComponent(who)}`;

/** Whose face the pointer is on. The rail's face opens its own menu, and a person's page is already all of this. */
const find = (t: Element) => {
  const el = faceOf(t);
  const what = el?.dataset['who'];
  return el && what && !el.closest('.rail,.pf-who') ? { what, el } : null;
};

export function FaceCards() {
  // A badge in the card opens its own card over this one.
  const { over, card, close } = useRestCard(find, '.fc,.bc');
  useEffect(() => {
    const press = (e: MouseEvent): void => {
      // A press on a badge in the card is the badge's.
      if ((e.target as Element).closest('.fc .bd-open,.bc')) return;
      close();
      if (e.defaultPrevented || e.button !== 0) return;
      const face = faceOf(e.target);
      const who = face?.dataset['who'];
      if (!face || !who || (e.target as Element).closest(PRESSED)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.metaKey || e.ctrlKey) window.open(hrefOf(who), '_blank', 'noopener');
      else navigate(hrefOf(who));
    };
    document.addEventListener('click', press, true);
    return () => document.removeEventListener('click', press, true);
  }, [close]);
  const who = over?.what;
  const { data } = useQuery({ queryKey: ['person-card', who], queryFn: ({ signal }) => get<PersonCard>(`/api/v1/people/${encodeURIComponent(who!)}/card`, signal), enabled: who !== undefined, staleTime: 60_000, retry: false });
  if (!over || !data) return null;
  return createPortal(
    <div className="fc" ref={card}>
      <div className="fc-who">
        <PersonFace who={userWho(data.id, data.name)} size="lg" />
        <div>
          <a href={hrefOf(data.id)}>{data.name}</a>
          {data.role || data.team ? <span>{[data.role, data.team].filter(Boolean).join(', ')}</span> : null}
        </div>
      </div>
      {data.runs.length ? (
        <p>
          Runs{' '}
          {data.runs.map((r, i) => (
            <span key={r.href}>
              {i ? ', ' : ''}
              <a href={r.href}>{r.name}</a>
            </span>
          ))}
        </p>
      ) : null}
      {data.badges.length ? (
        <ul className="fc-badges" data-badges={`of=${encodeURIComponent(data.id)}`}>
          {data.badges.map((b) => (
            <li key={b.id}>
              <BadgeButton art={b} size={38} mark={b.mark} rare={b.rare} />
              <div>
                <b>{b.name}</b>
                <span>{b.does}</span>
              </div>
            </li>
          ))}
        </ul>
      ) : null}
    </div>,
    document.body,
  );
}
