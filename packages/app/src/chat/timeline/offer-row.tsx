/**
 * The card for work a chat hands to an agent of its own (ORC-0069 point 3):
 * what will exist, how anyone can tell it is done, who makes it, what it
 * may spend, and where it is kept, each a line the person may change. Start
 * writes and starts it in one act; until then nothing is written. What
 * would keep it from starting at once is said before the press, read again
 * as the person comes back to the page. Once pressed it is the run's live
 * panel (run-panel.tsx). T3 Code has no such row: this card is the chat's
 * own.
 */
import { createContext, use, useEffect, useId, useState, type FormEvent, type ReactNode } from 'react';
import { OFFER_BRIEF_MAX, OFFER_USD_MAX, type OfferEnd, type OfferFacts, type OfferOutcome, type OfferPress } from '../../../../hub/src/sprout/offer-shape.ts';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';
import { Input } from '../ui/input.tsx';
import type { TimelineRowOf } from './rows.ts';
import { RunPanel } from './run-panel.tsx';

/** The person's click on a card, taken to the hub, and what the card says beside its work, read now. */
export interface OnOffer {
  /** Start with the lines as they left them, or Not now with null. It refuses with the hub's words. */
  readonly answer: (offer: string, start: OfferPress | null) => Promise<unknown>;
  readonly facts: () => Promise<OfferFacts | undefined>;
}
export const OfferCtx = createContext<OnOffer | null>(null);

const ENDED: Readonly<Record<OfferOutcome, string>> = { started: 'Started', waits: 'In line to start', stuck: 'It did not start', dropped: 'Not now' };
const TONE: Readonly<Record<OfferOutcome, string>> = { started: 'text-ok-ink', waits: 'text-info-ink', stuck: 'text-bad-ink', dropped: 'text-muted' };

const BOX = 'w-full min-w-0 rounded-m border border-line bg-sunken px-3 font-sans text-m text-ink outline-none transition-[border-color,box-shadow,background-color] duration-(--d-1) ease-out hover:border-line2 focus-visible:border-accent focus-visible:bg-raise focus-visible:shadow-(--halo) disabled:opacity-40';

/** The lines of a text, with any mark a person typed before one taken off. */
const linesOf = (text: string): string[] =>
  text
    .split('\n')
    .map((l) => l.replace(/^\s*[-*]\s+/, '').trim())
    .filter(Boolean);

/** The facts of a waiting card: as it was raised, then as they are each time the person looks at the page. */
function useFacts(raised: OfferFacts, waits: boolean): OfferFacts {
  const read = use(OfferCtx)?.facts;
  const [facts, setFacts] = useState(raised);
  useEffect(() => {
    if (!waits || !read) return;
    let live = true;
    const look = (): void => {
      if (document.visibilityState === 'hidden') return;
      // The hub that does not answer leaves the card as it was: Start reads them again.
      read().then((now) => live && now && setFacts(now), () => undefined);
    };
    look();
    document.addEventListener('visibilitychange', look);
    return () => {
      live = false;
      document.removeEventListener('visibilitychange', look);
    };
  }, [read, waits]);
  return facts;
}

function Line({ label, htmlFor, children }: { readonly label: string; readonly htmlFor: string; readonly children: ReactNode }) {
  return (
    <div className="grid min-w-0 gap-1">
      <label htmlFor={htmlFor} className="text-muted text-s">
        {label}
      </label>
      {children}
    </div>
  );
}

export function OfferRow({ row }: { readonly row: TimelineRowOf<'offer'> }) {
  const { settled, card } = row.entry;
  if (!settled) return <OfferForm row={row} />;
  const ended = <Settled settled={settled} title={settled.title || card.work.title} />;
  return settled.href ? <RunPanel href={settled.href} stuck={settled.outcome === 'stuck' ? settled.text : undefined} otherwise={ended} /> : ended;
}

/** How a card ended, in words: all there is of one put away, and what stands while its item is read. */
function Settled({ settled, title }: { readonly settled: OfferEnd; readonly title: string }) {
  return (
    <section className="rounded-m border border-line bg-raise px-3 py-2.5" data-row="offer" data-offer-state={settled.outcome} aria-label={`${ENDED[settled.outcome]}: ${settled.title}`}>
      <p className={cn('m-0 text-xs', TONE[settled.outcome])}>{ENDED[settled.outcome]}</p>
      <p className="m-0 pt-0.5 font-medium text-ink text-m [overflow-wrap:anywhere]">{title}</p>
      <p className="m-0 pt-1 text-muted text-s [overflow-wrap:anywhere]">
        {settled.text}
        {settled.href ? (
          <>
            {' '}
            <a href={settled.href} className="text-accent-ink underline underline-offset-2">
              {settled.outcome === 'stuck' ? 'Open it' : 'Follow it'}
            </a>
          </>
        ) : null}
      </p>
    </section>
  );
}

function OfferForm({ row }: { readonly row: TimelineRowOf<'offer'> }) {
  const on = use(OfferCtx);
  const { work, facts: raised } = row.entry.card;
  const facts = useFacts(raised, true);
  const id = useId();
  const [title, setTitle] = useState(work.title);
  const [done, setDone] = useState(work.done.join('\n'));
  const [brief, setBrief] = useState(work.brief ?? '');
  const [template, setTemplate] = useState(work.template);
  const [usd, setUsd] = useState(String(raised.usd));
  const [place, setPlace] = useState(raised.place);
  const [busy, setBusy] = useState<'start' | 'drop' | null>(null);
  const [refused, setRefused] = useState<string | null>(null);

  const lines = linesOf(done);
  const spend = Number(usd);
  const at = facts.places.find((p) => p.id === place);
  const holds = at?.waits ?? facts.waits;
  const whole = title.trim() !== '' && lines.length > 0 && spend > 0 && spend <= OFFER_USD_MAX && at !== undefined;

  const answer = (start: OfferPress | null): void => {
    if (!on || busy !== null) return;
    setBusy(start ? 'start' : 'drop');
    setRefused(null);
    on.answer(row.id, start).then(
      () => setBusy(null),
      (error: unknown) => {
        setBusy(null);
        setRefused(error instanceof Error && error.message ? error.message : 'That did not work.');
      },
    );
  };
  const press = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    if (whole) answer({ title: title.trim(), done: lines, ...(brief.trim() ? { brief: brief.trim() } : {}), template, usd: spend, place });
  };

  return (
    <form className="grid gap-3 rounded-m border border-line2 bg-raise px-3 py-3" onSubmit={press} data-row="offer" data-offer-state="waiting" aria-label={`Waits for your Start: ${work.title}`}>
      <p className="m-0 text-muted text-xs">Change any line, then press Start.</p>
      <Line label="What you get" htmlFor={`${id}-title`}>
        <Input id={`${id}-title`} maxLength={200} required value={title} onChange={(e) => setTitle(e.currentTarget.value)} />
      </Line>
      <Line label="It is done when" htmlFor={`${id}-done`}>
        <textarea id={`${id}-done`} className={cn(BOX, 'field-sizing-content max-h-60 min-h-15 resize-none py-1.5 leading-relaxed')} rows={Math.min(Math.max(lines.length, 2), 8)} maxLength={2600} required value={done} onChange={(e) => setDone(e.currentTarget.value)} />
      </Line>
      {work.brief ? (
        <Line label="What it needs to know" htmlFor={`${id}-brief`}>
          <textarea id={`${id}-brief`} className={cn(BOX, 'field-sizing-content max-h-40 min-h-15 resize-none py-1.5 leading-relaxed')} rows={3} maxLength={OFFER_BRIEF_MAX} value={brief} onChange={(e) => setBrief(e.currentTarget.value)} />
        </Line>
      ) : null}
      <div className="grid grid-cols-2 items-end gap-3">
        <Line label="Made by" htmlFor={`${id}-maker`}>
          <select id={`${id}-maker`} className={cn(BOX, 'h-8.5 sm:h-7.5')} value={template} onChange={(e) => setTemplate(e.currentTarget.value)}>
            {facts.makers.some((m) => m.name === template) ? null : <option value={template}>{template}</option>}
            {facts.makers.map((m) => (
              <option key={m.name} value={m.name}>
                {m.title}
              </option>
            ))}
          </select>
        </Line>
        <Line label="May spend up to, in US dollars" htmlFor={`${id}-usd`}>
          <Input id={`${id}-usd`} type="number" inputMode="decimal" min={0.5} max={OFFER_USD_MAX} step="any" required value={usd} onChange={(e) => setUsd(e.currentTarget.value)} />
        </Line>
      </div>
      <Line label="Kept in" htmlFor={`${id}-place`}>
        <select id={`${id}-place`} className={cn(BOX, 'h-8.5 sm:h-7.5')} value={place} onChange={(e) => setPlace(e.currentTarget.value)}>
          {at ? null : <option value={place}>Pick a list</option>}
          {facts.places.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </Line>
      <div className="grid gap-0.5 text-s">
        <p className="m-0 text-muted">
          You have {facts.runs.at} of {facts.runs.of} chats and runs open at once.
        </p>
        {holds ? (
          <p className="m-0 text-warn-ink [overflow-wrap:anywhere]" data-offer-waits="true">
            {holds}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={busy !== null || !on || !whole}>
          {busy === 'start' ? 'Starting' : 'Start'}
        </Button>
        <Button type="button" size="sm" variant="outline" disabled={busy !== null || !on} onClick={() => answer(null)}>
          Not now
        </Button>
        <span className="text-muted text-s">Nothing is written until you do.</span>
      </div>
      {refused !== null ? (
        <p className="m-0 text-bad-ink text-s [overflow-wrap:anywhere]" role="alert">
          {refused}
        </p>
      ) : null}
    </form>
  );
}
