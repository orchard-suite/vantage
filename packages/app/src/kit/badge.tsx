/**
 * A badge as it is drawn everywhere (VAN-5102): its shape says how it was
 * earned, its metal and dots how far, its color which part of the guide it
 * belongs to. One not earned is a dashed outline in the page's own ink. A
 * first is a small pin, and the founding badge a crest. The gradients and
 * lines they share are drawn once for the page, the first time a badge is.
 */
import { useLayoutEffect, useSyncExternalStore, type ReactNode } from 'react';
import type { BadgeArt as Art, ShownBadge } from '../../../hub/src/badges/shown.ts';
import { PATHS } from '../../../hub/src/web/icons.ts';
import { ALL_PARTS, contours, CREST, PART_KEY, SHAPES, starAt, tiltOf } from './badge-shapes.ts';
import { isIcon } from './icon.tsx';

/** From this size a disc or a seal names its part along its edge. */
const BIG = 70;
/** How each way of earning a badge is drawn. */
const DRAWN: Readonly<Record<Exclude<Art['look'], 'crest'>, keyof typeof SHAPES>> = { round: 'disc', pin: 'disc', seal: 'seal', star: 'star', moment: 'hex', steady: 'pent', about: 'oct' };
const METAL_NAME = ['not earned yet', 'bronze', 'silver', 'gold'] as const;
const m = (level: number, tone: '' | '-2' | '-3' | '-4'): string => `var(--bd-m${level}${tone})`;
const glyph = (name: string): string => PATHS[isIcon(name) ? name : 'help'];

let asked = false;
const heard = new Set<() => void>();
const ask = (): void => {
  if (asked) return;
  asked = true;
  for (const h of heard) h();
};
const listen = (h: () => void): (() => void) => {
  heard.add(h);
  return () => heard.delete(h);
};

/** What every badge on the page draws from. Mounted once, by the app; empty until a page shows a badge. */
export function BadgeDefs() {
  const on = useSyncExternalStore(listen, () => asked);
  if (!on) return null;
  return (
    <svg className="bd-defs" width="0" height="0" aria-hidden="true">
      <defs>
        {[1, 2, 3].map((l) => (
          <g key={l}>
            <linearGradient id={`bd-m${l}`} x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor={m(l, '')} />
              <stop offset=".34" stopColor={m(l, '-2')} />
              <stop offset=".52" stopColor={m(l, '')} />
              <stop offset=".72" stopColor={m(l, '-2')} />
              <stop offset="1" stopColor={m(l, '-3')} />
            </linearGradient>
            <linearGradient id={`bd-n${l}`} x1="1" y1="1" x2="0" y2="0">
              <stop offset="0" stopColor={m(l, '')} />
              <stop offset=".5" stopColor={m(l, '-2')} />
              <stop offset="1" stopColor={m(l, '-3')} />
            </linearGradient>
          </g>
        ))}
        {ALL_PARTS.map((p) => (
          <radialGradient key={p} id={`bd-e-${PART_KEY[p]}`} cx=".34" cy=".26" r=".95">
            <stop offset="0" stopColor={`var(--bd-${PART_KEY[p]})`} />
            <stop offset="1" stopColor={`var(--bd-${PART_KEY[p]}-2)`} />
          </radialGradient>
        ))}
        {contours().map((c) => (
          <path key={c.key} id={`bd-c-${c.key}`} d={c.d} />
        ))}
        <linearGradient id="bd-gloss" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--bd-shine)" stopOpacity=".34" />
          <stop offset="1" stopColor="var(--bd-shine)" stopOpacity="0" />
        </linearGradient>
        {Object.entries(SHAPES).map(([k, s]) => (
          <clipPath key={k} id={`bd-k-${k}`}>
            <path d={s.face} />
          </clipPath>
        ))}
        <clipPath id="bd-k-crest">
          <path d={CREST.face} />
        </clipPath>
        <path id="bd-text" d="M60 60m-45.6 0a45.6 45.6 0 0 1 91.2 0" />
      </defs>
    </svg>
  );
}

const Lines = ({ part, turn }: { readonly part: string; readonly turn: number }) => <use href={`#bd-c-${part}`} transform={`rotate(${turn} 60 60)`} fill="none" stroke="var(--bd-shine)" strokeOpacity=".2" strokeWidth=".8" />;

const Glyph = ({ name, ink, opacity, down = 0 }: { readonly name: string; readonly ink: string; readonly opacity: number; readonly down?: number }) => (
  <path d={glyph(name)} transform={`translate(39 ${39 + down}) scale(2.625)`} fill="none" stroke={ink} strokeOpacity={opacity} strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
);

/** The badge itself, in the 120 square. */
function Body({ art, big }: { readonly art: Art; readonly big: boolean }) {
  if (art.look === 'crest') {
    return (
      <>
        <path d={CREST.edge} fill="url(#bd-m3)" stroke={m(3, '-4')} strokeOpacity=".55" strokeWidth=".9" />
        <path d={CREST.ring} fill="url(#bd-n3)" />
        <g clipPath="url(#bd-k-crest)">
          <rect width="120" height="120" fill="var(--bd-field)" />
          <Lines part="start" turn={60} />
          <ellipse cx="60" cy="30" rx="44" ry="26" fill="url(#bd-gloss)" />
        </g>
        <path d={CREST.flag} fill="none" stroke={m(3, '')} strokeWidth="3.3" strokeLinecap="round" strokeLinejoin="round" />
      </>
    );
  }
  const look = DRAWN[art.look];
  const s = SHAPES[look];
  if (!art.level) {
    return (
      <>
        <path d={s.edge} fill="none" stroke="currentColor" strokeOpacity=".34" strokeWidth="1.4" strokeDasharray="3.5 3.5" />
        <Glyph name={art.icon} ink="currentColor" opacity={0.36} />
      </>
    );
  }
  // One earned once has a single level, and wears gold.
  const metal = art.metal ? art.level : 3;
  const key = PART_KEY[art.part];
  const round = look === 'disc' || look === 'seal' || look === 'star';
  return (
    <>
      <path d={s.edge} fill={`url(#bd-m${metal})`} stroke={m(metal, '-4')} strokeOpacity=".55" strokeWidth=".8" strokeLinejoin="round" />
      {look === 'star' ? <circle cx="60" cy="60" r="46" fill={`url(#bd-n${metal})`} /> : null}
      {look === 'disc' && !big ? <circle cx="60" cy="60" r="50" fill="none" stroke={m(metal, '-4')} strokeOpacity=".38" strokeWidth="3.4" strokeDasharray="1.3 2.3" /> : null}
      <path d={s.ring} fill={`url(#bd-n${metal})`} />
      <path d={s.face} fill={`url(#bd-e-${key})`} />
      <g clipPath={`url(#bd-k-${look})`}>
        <Lines part={key} turn={tiltOf(art.id)} />
        <ellipse cx="60" cy={round ? 33 : 32} rx={round ? 42 : 44} ry={round ? 25 : 26} fill="url(#bd-gloss)" />
      </g>
      {big && (look === 'disc' || look === 'seal') ? (
        <text className="bd-edge" fill={m(metal, '-4')} textAnchor="middle">
          <textPath href="#bd-text" startOffset="50%">
            {(art.part === 'Plan and run a program' ? 'Plan and run' : art.part).toUpperCase()}
          </textPath>
        </text>
      ) : null}
      <Glyph name={art.icon} ink="var(--bd-cut)" opacity={0.35} down={1.3} />
      <Glyph name={art.icon} ink="var(--bd-glyph)" opacity={1} />
      {art.metal
        ? [0, 1, 2].map((i) => <circle key={i} cx={51 + i * 9} cy={round ? s.dots - Math.abs(i - 1) * 0.8 : s.dots} r="2.7" fill={i < art.level ? 'var(--bd-ivory)' : m(metal, '-4')} fillOpacity={i < art.level ? 1 : 0.32} stroke={m(metal, '-4')} strokeWidth="1" />)
        : null}
    </>
  );
}

/** Prestige: the badge sits in a navy ring edged in gold, its stars in a pill at the foot. Past five, one star and the number. */
function Prestige({ stars, children }: { readonly stars: number; readonly children: ReactNode }) {
  const many = stars > 5;
  const width = many ? 40 : 20 + stars * 13;
  return (
    <>
      <circle cx="60" cy="60" r="58.5" fill="url(#bd-m3)" />
      <circle cx="60" cy="60" r="56.6" fill="var(--bd-navy)" />
      <g transform="translate(10.8 10.8) scale(.82)">{children}</g>
      <rect x={60 - width / 2} y="100" width={width} height="19" rx="9.5" fill="var(--bd-navy)" stroke={m(3, '-2')} strokeWidth="1.8" />
      {many ? (
        <>
          <path d={starAt(50, 110, 6)} fill="var(--bd-star)" />
          <text className="bd-many" x="59" y="114.2" fill="var(--bd-star)">
            {stars}
          </text>
        </>
      ) : (
        Array.from({ length: stars }, (_, i) => <path key={i} d={starAt(60 + (i - (stars - 1) / 2) * 13, 110, 6)} fill="var(--bd-star)" />)
      )}
    </>
  );
}

/** The mark at a badge's shoulder: 1 for the first here to reach this, a star for the only one here who has. */
const Mark = ({ kind, size }: { readonly kind: 'first' | 'only'; readonly size: number }) => (
  <svg className="bd-mark" width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
    <circle cx="20" cy="20" r="19.5" fill="var(--bd-ivory)" />
    <circle cx="20" cy="20" r="17" fill="url(#bd-m3)" stroke={m(3, '-4')} strokeOpacity=".5" strokeWidth=".8" />
    <circle cx="20" cy="20" r="13.6" fill="var(--bd-navy)" />
    {kind === 'first' ? (
      <path d="M16.2 15.6 21 12.4V27.6M16.6 27.6h8.6" fill="none" stroke={m(3, '')} strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round" />
    ) : (
      <path d="M20 9.6C20.9 16.4 23.6 19.1 30.4 20 23.6 20.9 20.9 23.6 20 30.4 19.1 23.6 16.4 20.9 9.6 20 16.4 19.1 19.1 16.4 20 9.6Z" fill={m(3, '')} />
    )}
  </svg>
);

/** What a badge says to someone who cannot see it. */
export function badgeWords(art: Art, mark?: ShownBadge['mark']): string {
  const level = art.look === 'crest' ? 'given' : !art.level ? METAL_NAME[0] : art.metal ? `${art.stars ? `prestige ${art.stars}, ` : ''}${METAL_NAME[art.level] ?? ''}` : 'earned';
  return `${art.name}, ${level}${mark === 'only' ? ', the only one here' : mark === 'first' ? ', first here' : ''}`;
}

/** Which badge a drawing is, for the card over it (frame/badge-cards.tsx). A surprise has none until it is earned. */
export const isOf = (art: Art): { readonly 'data-badge'?: string } => (art.id.startsWith('surprise:') ? {} : { 'data-badge': art.id });

/** A badge at a size. `label` says its words where no name stands beside it. */
export function BadgeArt({ art, size, mark, rare, label = false }: { readonly art: Art; readonly size: number; readonly mark?: ShownBadge['mark']; readonly rare?: boolean | undefined; readonly label?: boolean }) {
  useLayoutEffect(ask, []);
  const words = label ? { role: 'img', 'aria-label': badgeWords(art, mark) } : { 'aria-hidden': true as const };
  const body = <Body art={art} big={size >= BIG} />;
  return (
    <span className={`bdg${rare ? ` bd-rare bd-rare-${art.metal ? art.level : 3}` : ''}`} style={{ width: size, height: size }} {...isOf(art)} {...words}>
      <svg width={size} height={size} viewBox="0 0 120 120">
        {art.stars > 0 && art.level > 0 ? <Prestige stars={art.stars}>{body}</Prestige> : body}
      </svg>
      {mark ? <Mark kind={mark} size={Math.max(17, Math.round(size * 0.34))} /> : null}
    </span>
  );
}

/** A first: a small pin in its part's color, or its dashed outline. */
export function Pin({ art, size, label = false }: { readonly art: Art; readonly size: number; readonly label?: boolean }) {
  const on = art.level > 0;
  const key = PART_KEY[art.part];
  const words = label ? { role: 'img', 'aria-label': `${art.name}${on ? '' : ', not yet'}` } : { 'aria-hidden': true as const };
  return (
    <svg className={`bd-pin${on ? '' : ' off'}`} width={size} height={size} viewBox="0 0 48 48" {...isOf(art)} {...words}>
      {on ? (
        <>
          <circle cx="24" cy="24" r="22.5" fill={`var(--bd-${key})`} stroke="var(--bd-ivory)" strokeWidth="2.4" />
          <circle cx="24" cy="24" r="23.4" fill="none" stroke={`var(--bd-${key}-2)`} strokeWidth="1.1" />
        </>
      ) : (
        <circle cx="24" cy="24" r="22.5" fill="none" stroke="currentColor" strokeOpacity=".45" strokeWidth="1.6" strokeDasharray="3.5 3.5" />
      )}
      <path d={glyph(art.icon)} transform="translate(13.2 13.2) scale(1.35)" fill="none" stroke={on ? 'var(--bd-shine)' : 'currentColor'} strokeOpacity={on ? 1 : 0.6} strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Whichever of the two it is. */
export const AnyBadge = (p: { readonly art: Art; readonly size: number; readonly mark?: ShownBadge['mark']; readonly rare?: boolean | undefined; readonly label?: boolean }) => (p.art.look === 'pin' ? <Pin art={p.art} size={p.size} label={p.label ?? false} /> : <BadgeArt {...p} />);
