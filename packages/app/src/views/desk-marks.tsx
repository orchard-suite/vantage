/**
 * The Desk's small marks (VAN-5024): a row's glyph in its tone, none of
 * them moving; who asked, with their face; how long ago, with the instant
 * on hover; prose the hub rendered; and why a row sits where it does.
 */
import type { ReactNode } from 'react';
import type { Asker } from '../../../hub/src/desk/queue.ts';
import type { Weight } from '../../../hub/src/desk/weight.ts';
import { ageOf, daysTo, urgencyOf } from '../../../hub/src/desk/words.ts';
import { whenText } from '../../../hub/src/day.ts';
import type { Glyph, Tone } from '../../../hub/src/web/desk-model.ts';
import type { Prose } from '../../../hub/src/web/desk-stage-model.ts';
import { agentWords, named } from '../lib/people.ts';
import { AgentMark, PersonFace, SystemFace } from '../kit/marks.tsx';
import { Time } from '../kit/time.tsx';
import { toWho } from '../../../hub/src/auth/address.ts';

const PATHS: Record<Glyph, ReactNode> = {
  approve: (
    <>
      <circle cx="8" cy="8" r="6.25" className="gs" />
      <path d="M8 4.8V8l2.2 1.4" className="gs" />
    </>
  ),
  waiting: (
    <>
      <circle cx="8" cy="8" r="6.25" className="gs" />
      <circle cx="8" cy="8" r="2.6" className="gf" />
    </>
  ),
  stopped: (
    <>
      <circle cx="8" cy="8" r="7" className="gf" />
      <rect x="5.6" y="5" width="1.6" height="6" rx=".5" className="gk" />
      <rect x="8.8" y="5" width="1.6" height="6" rx=".5" className="gk" />
    </>
  ),
  decide: (
    <>
      <rect x="3.3" y="3.3" width="9.4" height="9.4" rx="1.6" transform="rotate(45 8 8)" className="gs" />
      <path d="M8 5.6v4.8" className="gs" />
    </>
  ),
  review: (
    <>
      <circle cx="8" cy="8" r="6.25" className="gs gd" />
      <path d="M5.4 8.2l1.8 1.8 3.4-3.6" className="gs" />
    </>
  ),
  freed: (
    <>
      <circle cx="8" cy="8" r="6.25" className="gs" />
      <path d="M6.6 5.4l3.2 2.6-3.2 2.6z" className="gf" />
    </>
  ),
  noticed: (
    <>
      <circle cx="8" cy="8" r="6.25" className="gs" />
      <path d="M8 4.8v3.8" className="gs" />
      <circle cx="8" cy="11" r=".9" className="gf" />
    </>
  ),
  task: (
    <>
      <rect x="2.6" y="2.6" width="10.8" height="10.8" rx="2.4" className="gs" />
      <path d="M5.4 8.2l1.8 1.8 3.4-3.6" className="gs" />
    </>
  ),
  mention: (
    <>
      <circle cx="8" cy="8" r="2.4" className="gs" />
      <path d="M10.4 8v.9a1.7 1.7 0 0 0 3.4 0V8a5.8 5.8 0 1 0-2.3 4.6" className="gs" />
    </>
  ),
};

export function DeskGlyph({ g, tone, size = 16 }: { readonly g: Glyph; readonly tone: Tone; readonly size?: number }) {
  return (
    <svg className={`dq-g t-${tone}`} width={size} height={size} viewBox="0 0 16 16" aria-hidden="true">
      {PATHS[g]}
    </svg>
  );
}

/** An asker's face and name. */
export function AskerLine({ a }: { readonly a: Asker }) {
  switch (a.kind) {
    case 'agent':
      return (
        <>
          <AgentMark a={a.shown ?? { label: a.name }} live={a.live} />
          <b>{a.shown ? agentWords(a.shown) : a.name}</b>
        </>
      );
    case 'person':
      return (
        <>
          <PersonFace who={toWho(a.name)} size="row" />
          <b>{named(a.name)}</b>
        </>
      );
    case 'system':
      return (
        <>
          <SystemFace name={a.name} size="sm" />
          <b>{a.name}</b>
        </>
      );
    case 'hub':
      return (
        <>
          <SystemFace name="Vantage" size="sm" />
          <b>Vantage</b>
        </>
      );
  }
}

/** How long ago, with the instant on hover. */
export const Ago = ({ at }: { readonly at: string }) => (
  <Time at={at} title={whenText(at)}>
    {ageOf(at)}
  </Time>
);

/** Markdown a person wrote, as the hub rendered and escaped it. */
export const ProseBlock = ({ p, className = 'sg-prose' }: { readonly p: Prose; readonly className?: string }) => <div className={className} dangerouslySetInnerHTML={{ __html: p.html }} />;

const cap = (w: string): string => w.charAt(0).toUpperCase() + w.slice(1);

/** Why a row sits where it does, as small tokens; nothing when nothing waits on it. */
export function WhyTokens({ w }: { readonly w: Weight }) {
  const urgent = w.urgency && (w.frees || w.milestone || urgencyOf(w.urgency) === 3);
  if (!w.frees && !urgent && !w.milestone) return null;
  return (
    <span className="dq-why">
      {w.frees ? (
        <span className="dq-tok">
          <i className="tk-frees" />
          Frees {w.frees}
        </span>
      ) : null}
      {urgent && w.urgency ? (
        <span className="dq-tok">
          <i className={`tk-u${urgencyOf(w.urgency)}`} />
          {cap(w.urgency)}
        </span>
      ) : null}
      {w.milestone ? <span className="dq-tok ms">{`${w.milestone.title} · ${daysTo(w.milestone.date, Date.now()).text}`}</span> : null}
    </span>
  );
}

/** Where a plan lands, as a chip before what it is about; a place people use is marked, never by colour alone. */
export const WhereChip = ({ where }: { readonly where: { readonly name: string; readonly live: boolean } }) => (
  <span className={`ap-where${where.live ? ' live' : ''}`} {...(where.live ? { title: 'People use what this changes' } : {})}>
    {where.live ? <span aria-hidden="true">◆ </span> : null}
    {where.name}
    {where.live ? <span className="sr-only">, in use</span> : null}
  </span>
);
