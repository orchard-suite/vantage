/**
 * The card over a face, and the page a press on it opens (VAN-5102). Every
 * face and name of a person says whose it is (kit/marks.tsx); one listener
 * for the whole page hears the pointer rest on one, and the press. A face
 * inside a button or a link keeps what that does.
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import type { PersonCard } from '../../../hub/src/people/profile.ts';
import { userWho } from '../../../hub/src/auth/address.ts';
import { BadgeArt } from '../kit/badge.tsx';
import { PersonFace } from '../kit/marks.tsx';
import { get } from '../lib/api.ts';
import { navigate } from '../lib/router.ts';

/** How long the pointer rests on a face before its card opens, and how long the card waits for the pointer to reach it. */
const REST_MS = 350;
const GRACE_MS = 200;
/** What already does something when pressed: the face in it is only its mark. */
const OWN = 'a,button,label,summary,input,textarea,[contenteditable=true],[role=button],[role=option],[role=menuitem],[role=menuitemradio],[role=tab],[draggable=true]';

const faceOf = (t: EventTarget | null): HTMLElement | null => (t as Element | null)?.closest?.<HTMLElement>('[data-who]') ?? null;
const hrefOf = (who: string): string => `/people/${encodeURIComponent(who)}`;

interface Over {
  readonly who: string;
  readonly at: DOMRect;
}

export function FaceCards() {
  const [over, setOver] = useState<Over | null>(null);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let timer = 0;
    const later = (then: () => void, ms: number): void => {
      clearTimeout(timer);
      timer = window.setTimeout(then, ms);
    };
    const enter = (e: PointerEvent): void => {
      if (e.pointerType !== 'mouse') return;
      if (card.current?.contains(e.target as Node)) return clearTimeout(timer);
      const face = faceOf(e.target);
      const who = face?.dataset['who'];
      // The rail's face opens its own menu, and a person's page is already all of this.
      if (face && who && !face.closest('.rail,.pf-who')) later(() => setOver({ who, at: face.getBoundingClientRect() }), REST_MS);
      else later(() => setOver(null), GRACE_MS);
    };
    const hide = (): void => {
      clearTimeout(timer);
      setOver(null);
    };
    const press = (e: MouseEvent): void => {
      hide();
      if (e.defaultPrevented || e.button !== 0) return;
      const face = faceOf(e.target);
      const who = face?.dataset['who'];
      if (!face || !who || (e.target as Element).closest(OWN)) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.metaKey || e.ctrlKey) window.open(hrefOf(who), '_blank', 'noopener');
      else navigate(hrefOf(who));
    };
    document.addEventListener('pointerover', enter);
    document.addEventListener('click', press, true);
    document.addEventListener('scroll', hide, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('pointerover', enter);
      document.removeEventListener('click', press, true);
      document.removeEventListener('scroll', hide, true);
    };
  }, []);
  const { data } = useQuery({ queryKey: ['person-card', over?.who], queryFn: ({ signal }) => get<PersonCard>(`/api/v1/people/${encodeURIComponent(over!.who)}/card`, signal), enabled: over !== null, staleTime: 60_000, retry: false });
  // Under the face, or above it when there is no room below, and inside the window.
  useLayoutEffect(() => {
    const el = card.current;
    if (!el || !over) return;
    const r = over.at;
    const below = r.bottom + 6;
    el.style.left = `${Math.max(8, Math.min(r.left, innerWidth - el.offsetWidth - 8))}px`;
    el.style.top = `${below + el.offsetHeight > innerHeight - 8 ? Math.max(8, r.top - el.offsetHeight - 6) : below}px`;
  }, [over, data]);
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
        <div className="fc-badges">
          {data.badges.map((b) => (
            <BadgeArt key={b.id} art={b} size={38} mark={b.mark} rare={b.rare} label />
          ))}
        </div>
      ) : null}
    </div>,
    document.body,
  );
}
