/**
 * One row of the work list, part by part (VAN-5073): where it stands, its
 * key, its type, its title, the facts a reader chose to see, and what they
 * can do with it now. The same parts draw a phone's row, laid another way.
 */
import type { ReactNode } from 'react';
import { resting } from '../../../../hub/src/web/orchestrate-filter.ts';
import type { WorkRow } from '../../../../hub/src/web/orchestrate-work-model.ts';
import { STAND_WORD, standOf, type Column } from '../../../../hub/src/web/worklist-model.ts';
import { peopleWords } from '../../../../hub/src/tracking/asker-shape.ts';
import { LOOK_TEXT } from '../../../../hub/src/tracking/look-shape.ts';
import type { Look } from '../../../../hub/src/tracking/look.ts';
import { Icon } from '../../kit/icon.tsx';
import { Ring } from '../../kit/marks.tsx';
import { bringBack, useOz, usePlans, type Oz } from '../orchestrate-kit.tsx';
import { and, cap, dayText, plansOf, sizeWord, typeWord } from '../orchestrate-model.ts';
import type { useStart } from '../start-ask.tsx';

/** A type's own color: a feature, a bug, and gray for every other. */
export function TypeMark({ t }: { readonly t: string | undefined }) {
  const word = typeWord(t);
  if (!word) return null;
  return <span className={`ls-ty ${toneOf(word)}`}>{word}</span>;
}
const toneOf = (word: string): string => ({ Feature: 'feature', Bug: 'bug' })[word] ?? '';

/** Its ring: what class it is in, and whether anyone is on it. */
export function RowRing({ r }: { readonly r: WorkRow }) {
  if (r.closed) return <Ring cls="done" />;
  if (r.state === 'aside') return <Ring cls="parked" />;
  const moving = r.started || r.state === 'building';
  const look: Look = moving ? (r.state === 'building' ? 'building' : 'paused') : 'planned';
  return <Ring cls={moving ? 'in-progress' : 'not-started'} look={look} />;
}

/** How long it has stood where it is. */
const daysSince = (day: string, today: string): string => `${Math.max(0, Math.round((Date.parse(today) - Date.parse(day)) / 86_400_000))}d`;

/** What a fact of a row says; nothing where it has none. */
export function factOf(r: WorkRow, c: Column, { p, n, today }: Pick<Oz, 'p' | 'n' | 'today'>): string {
  switch (c) {
    case 'type':
      return typeWord(r.type);
    case 'state':
      return r.says ?? STAND_WORD[standOf(r)];
    case 'program':
      return (r.lane && n.lane.get(r.lane)) || '';
    case 'plan':
      return and(plansOf(r, n).map((k) => n.plan[k]?.title ?? k));
    case 'epic':
      return r.epic ? (n.epic.get(r.epic) ?? r.epic) : '';
    case 'priority':
      return r.priority ? cap(r.priority) : '';
    case 'size':
      return sizeWord(r.size);
    case 'created':
      return r.created ? dayText(r.created, today) : '';
    case 'updated':
      return r.moved ? dayText(r.moved, today) : '';
    case 'due':
      return r.dueOn ? dayText(r.dueOn, today) : '';
    case 'site':
      return r.site ? (p.work?.sites[r.site]?.name ?? r.site.replace(/^domain:/, '')) : '';
    case 'tags':
    case 'waits':
    case 'built':
      return (r[c] ?? []).join(', ');
    case 'frees':
      return r.frees ? String(r.frees) : '';
    case 'asked':
      return r.asked ? peopleWords(r.asked) : '';
    case 'age':
      return r.since ? daysSince(r.since, today) : '';
    case 'forecast':
    case 'parts':
    case 'failed':
      return p.work?.wide?.[r.key]?.[c] ?? '';
    case 'left':
      return r.left?.says ?? '';
    case 'askers':
    case 'asker':
    case 'owner':
    case 'holder':
    case 'ref':
      return r[c] ?? '';
  }
}

/** What a time left is for, and the moment it runs out, in the reader's own zone. */
const leftTitle = ({ left }: WorkRow): string => (!left ? '' : left.due === undefined ? `${left.what}: ${left.says}` : `${left.what} ${left.late ? 'was due' : 'due'} ${new Date(left.due).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}`);

export function Fact({ r, c }: { readonly r: WorkRow; readonly c: Column }) {
  const oz = useOz();
  const text = factOf(r, c, oz);
  const href = c === 'site' && r.site ? oz.p.work?.sites[r.site]?.href : undefined;
  return (
    <span className={`wl-c${(c === 'due' && r.due === 'late') || (c === 'left' && r.left?.late) ? ' late' : ''}`} title={(c === 'left' ? leftTitle(r) : text) || undefined}>
      {href ? <a href={href}>{text}</a> : text}
    </span>
  );
}

/** What a row says under its title; `queued` says a request's group and time left there, where no column has room to. */
export function Under({ r, epic, queued }: { readonly r: WorkRow; readonly epic: string | undefined; readonly queued: boolean }) {
  return (
    <>
      {r.epicItself ? <small>An epic: its work goes in a plan, not the epic itself</small> : null}
      {r.request && r.built?.length ? <small>Built by {r.built.join(', ')}</small> : null}
      {queued && (r.askers || r.left) ? (
        <small title={leftTitle(r) || undefined}>
          {r.askers}
          {r.askers && r.left ? ', ' : null}
          {r.left ? <span className={r.left.late ? 'late' : undefined}>{r.left.says}</span> : null}
        </small>
      ) : null}
      {r.look ? (
        <small className="wl-look">
          {LOOK_TEXT}: {and(r.look)} {r.look.length === 1 ? 'is' : 'are'} blank
        </small>
      ) : null}
      {epic ? <small>{epic}</small> : null}
    </>
  );
}

/** Whether a row waits, moves, or stands with words alone, which a phone says on a line of its own. */
export type Ends = 'act' | 'words' | 'none';
export function endsOf(r: WorkRow): Ends {
  if (r.closed || r.epicItself) return 'none';
  const at = standOf(r);
  if (at === 'ready' && r.byHand) return r.says || r.frees ? 'words' : 'none';
  return at === 'blocked' || at === 'moving' ? 'words' : (at === 'ready' || at === 'aside') && r.reads && !(at === 'ready' && r.yes) ? 'none' : 'act';
}

/** The end of a row: the one thing a person can do with it, or what it waits on. */
export function End({ r, go, open }: { readonly r: WorkRow; readonly go: ReturnType<typeof useStart>; readonly open: () => void }): ReactNode {
  const { n, run } = useOz();
  if (endsOf(r) === 'none') return null;
  if (r.off)
    return (
      <a className="btn sm" href={r.href}>
        Answer
      </a>
    );
  switch (standOf(r)) {
    case 'you':
    case 'incoming':
      return (
        <button type="button" className="btn sm" onClick={open}>
          Answer
        </button>
      );
    case 'ready':
      return (
        <>
          {r.says ? <span className="fr">{r.says}</span> : r.frees ? <span className="fr">frees {r.frees}</span> : null}
          {r.byHand ? null : (
            <button type="button" className="btn sm" title={r.go} aria-expanded={go.open} disabled={go.busy} onClick={() => void go.press()}>
              {go.open ? null : <Icon name="play" size={12} />}
              {go.open ? 'Cancel' : r.yes ? 'Ask to start' : 'Start'}
            </button>
          )}
        </>
      );
    case 'blocked': {
      const [first, ...rest] = r.waits ?? [];
      if (!first) return <span className="ls-after">{r.says ?? 'Waiting'}</span>;
      const on = n.byKey.get(first);
      return (
        <span className="ls-after">
          after {on ? <a href={on.href} title={on.title}>{first}</a> : first}
          {rest.length ? ' ' : null}
          {rest.length ? <span title={rest.join(', ')}>and {rest.length} more</span> : null}
        </span>
      );
    }
    case 'moving':
      return (
        <span className="wl-after" title={r.go}>
          {r.says ?? (resting(r) ? 'Nobody on it' : 'Being worked on')}
        </span>
      );
    case 'aside':
      return (
        <button type="button" className="btn sm" title={r.says} onClick={() => void run('Bringing it back', async () => (await bringBack(r), `${r.key} is back.`))}>
          Bring back
        </button>
      );
    case 'done':
      return null;
  }
}

/** The start of a row where nobody builds it: the item's own go. */
export const usePlainStart = (key: string): (() => void) => {
  const plans = usePlans();
  return () => plans.start([key]);
};
