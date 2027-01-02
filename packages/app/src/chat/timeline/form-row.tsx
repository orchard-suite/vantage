/**
 * The card for an Orrery action's form in the chat (VAN-5109). Sprout fills
 * in what its person said; they fill in the rest and submit it, in Orrery's
 * own page (form-frame.tsx), and the run that follows shows in the same
 * card. What they type is kept as they type it. A form thrown away or put
 * on the calendar is one line, and so is a run that was over when the chat
 * opened. T3 Code has no such row: this card is the chat's own.
 */
import { createContext, use, useEffect, useRef, useState, type ReactNode } from 'react';
import { WebLink } from '../../kit/web-link.tsx';
import type { FormCard, FormHolds, FormMove, FormNow, FormStand } from '../../../../hub/src/sprout/form-shape.ts';
import { FormFrame } from './form-frame.tsx';
import type { TimelineRowOf } from './rows.ts';

/** A form as it is kept, read now, and each change of it, taken to the hub. */
export interface OnForm {
  readonly read: (form: string) => Promise<FormNow | undefined>;
  readonly move: (form: string, move: FormMove) => Promise<unknown>;
}
export const FormCtx = createContext<OnForm | null>(null);

/** How long a person's typing rests before it is kept. */
const KEEP_MS = 500;

/** Keeps what the form holds once the typing rests, and at once when asked or when the card goes. */
function useKept(form: string, on: OnForm | null): { readonly keep: (holds: FormHolds) => void; readonly now: () => Promise<unknown>; readonly drop: () => void } {
  const waits = useRef<FormHolds | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const drop = (): void => {
    clearTimeout(timer.current);
    waits.current = null;
  };
  const now = async (): Promise<unknown> => {
    const holds = waits.current;
    drop();
    // What did not reach the hub is still in the form, and its next change carries it all.
    return holds && on ? on.move(form, { kind: 'holds', holds }).catch(() => undefined) : undefined;
  };
  const last = useRef(now);
  useEffect(() => {
    last.current = now;
  });
  useEffect(() => () => void last.current(), []);
  const keep = (holds: FormHolds): void => {
    clearTimeout(timer.current);
    waits.current = holds;
    timer.current = setTimeout(() => void last.current(), KEEP_MS);
  };
  return { keep, now, drop };
}

/** What is left before the form can go, in a few words. */
function left(holds: FormHolds | null): string {
  if (!holds) return '';
  if (holds.missing.length) return `${holds.missing.length} left to fill in`;
  return holds.wrong.length ? 'One answer needs a look' : 'Ready';
}

function Card({ kicker, state, title, children }: { readonly kicker: string; readonly state: string; readonly title: string; readonly children?: ReactNode }) {
  return (
    <section className="w-full max-w-150 rounded-m border border-line bg-raise px-3 py-2.5" data-row="form" data-form-state={state} aria-label={`${kicker}: ${title}`}>
      <p className="m-0 flex flex-wrap justify-between gap-x-3 text-muted text-xs">
        <span>{kicker}</span>
        <span data-form-left="true">{state}</span>
      </p>
      <p className="m-0 pt-0.5 font-medium text-ink text-m [overflow-wrap:anywhere]">{title}</p>
      {children}
    </section>
  );
}

/** The card's title once it was sent: the action, and who or what it is for. */
const sentTitle = (card: FormCard, on: string | null): string => {
  const about = on ?? card.about;
  return about ? `${card.title}: ${about}` : card.title;
};

export function FormRow({ row }: { readonly row: TimelineRowOf<'form'> }) {
  const { card, stand, seq } = row.entry;
  const on = use(FormCtx);
  const { keep, now, drop } = useKept(row.id, on);
  const [holds, setHolds] = useState<FormHolds | null>(null);
  // The run as the page here tells it, which is ahead of what the hub says back.
  const [told, setTold] = useState<FormStand | null>(null);
  // Sent from the page here, which alone holds what the run gives back: it stays, whatever its address would be now.
  const [here, setHere] = useState(false);
  const [wasOver] = useState(stand?.kind === 'run' && stand.over);
  const ends = told ?? stand;

  const moved = (move: FormMove): void => {
    if (move.kind === 'holds') {
      if (ends) return;
      setHolds(move.holds);
      keep(move.holds);
      return;
    }
    drop();
    if (move.kind === 'run') setHere((was) => was || !stand);
    setTold(move);
    void on?.move(row.id, move).catch(() => undefined);
  };
  const start = async () => {
    await now();
    const kept = await on?.read(row.id);
    return kept?.fill ?? { inputs: {} };
  };

  if (ends?.kind === 'discarded') return <Card kicker="Orrery form" state="Discarded" title={card.title} />;
  if (ends?.kind === 'scheduled') {
    return (
      <Card kicker="You submitted this" state="Runs later" title={sentTitle(card, null)}>
        <p className="m-0 pt-1 text-s">
          <WebLink href={ends.href}>See when in Orrery</WebLink>
        </p>
      </Card>
    );
  }
  if (ends && wasOver) {
    return (
      <Card kicker="You submitted this" state={ends.word} title={sentTitle(card, ends.on)}>
        <p className="m-0 pt-1 text-s">
          <WebLink href={`${card.web.replace(/\/+$/, '')}/runs/${encodeURIComponent(ends.run)}`}>Open it in Orrery</WebLink>
        </p>
      </Card>
    );
  }
  const form = !ends || here;
  return (
    <Card kicker={ends ? 'You submitted this' : 'Orrery form'} state={ends ? ends.word : left(holds)} title={ends ? sentTitle(card, ends.on) : card.title}>
      {/* A page that is the form, and one that is its run, are two pages; the form that was sent here goes on as its own run. */}
      <FormFrame
        key={form ? 'form' : 'run'}
        web={card.web}
        path={form ? `/embed/actions/${encodeURIComponent(card.action)}` : `/embed/runs/${encodeURIComponent(ends.run)}`}
        title={`${card.title}, from Orrery`}
        {...(form ? { start, added: { seq, fill: card.added } } : {})}
        onMove={moved}
      />
    </Card>
  );
}
