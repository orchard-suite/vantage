/**
 * What Sprout changed on one of the person's Sprout cards because they
 * asked (VAN-5096): the card's name, the lines it added and took away, and
 * Undo, which puts the card back to what it said before. The name opens
 * the card. The chat's own row: T3 Code keeps no such cards.
 */
import { use, useState } from 'react';
import { Button } from '../ui/button.tsx';
import { cn } from '../ui/cn.ts';
import { TuneCtx } from './held-act-row.tsx';
import { OpenThingCtx } from './made-row.tsx';
import type { TimelineRowOf } from './rows.ts';

export function TunedRow({ row }: { readonly row: TimelineRowOf<'tuned'> }) {
  const tune = use(TuneCtx);
  const open = use(OpenThingCtx);
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState<string | null>(null);
  const { card, title, version, added, removed, undone } = row.entry;
  const href = `/settings/sprout/${card}`;
  const undo = (): void => {
    if (!tune || busy) return;
    setBusy(true);
    setRefused(null);
    tune
      .undo(version)
      .catch((e: unknown) => setRefused(e instanceof Error && e.message ? e.message : 'That did not work.'))
      .finally(() => setBusy(false));
  };
  return (
    <section className={cn('grid gap-1.5 rounded-l border border-line bg-raise px-3.5 py-3', undone && 'text-muted')} data-row="tuned" aria-label={`${title}: ${undone ? 'put back' : 'changed'}`}>
      <p className="m-0 flex items-center justify-between gap-2">
        <a
          href={href}
          className="font-semibold text-ink text-m no-underline hover:underline"
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey) return;
            e.preventDefault();
            open(href);
          }}
        >
          {title}
        </a>
        {undone ? (
          <span className="text-muted text-s">Put back</span>
        ) : (
          <Button size="sm" variant="outline" disabled={busy || !tune} onClick={undo}>
            Undo
          </Button>
        )}
      </p>
      {removed.map((l) => (
        <span key={`-${l}`} className={cn('rounded-s px-2.25 py-1.25 text-s [overflow-wrap:anywhere]', undone ? 'bg-sunken' : 'bg-bad-bg text-bad-ink')}>
          <span className="sr-only">Taken away: </span>
          {l}
        </span>
      ))}
      {added.map((l) => (
        <span key={`+${l}`} className={cn('rounded-s px-2.25 py-1.25 text-s [overflow-wrap:anywhere]', undone ? 'bg-sunken line-through' : 'bg-ok-bg text-ok-ink')}>
          <span className="sr-only">Added: </span>
          {l}
        </span>
      ))}
      {refused !== null ? (
        <p className="m-0 text-bad-ink text-s" role="alert">
          {refused}
        </p>
      ) : null}
    </section>
  );
}
