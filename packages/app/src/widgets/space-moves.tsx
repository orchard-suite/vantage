/**
 * A space's next moves (VAN-5059 point 12; the hub's `web/space-moves.ts`
 * ranks them): the one to do first as a card with its items and its acts,
 * then what to unstick, decide, and tidy in batches, each a sentence with
 * the items it names and its acts, then the ways to start something new,
 * unless the board holds those as a part of their own (`StartWidget`).
 * A start goes through the item's own start ask (VAN-3211), one item at a
 * time; a question about its work hands the chief of staff the words to
 * send, and making something new opens a conversation of its own.
 */
import { createContext, useContext, useState, type ReactNode } from 'react';
import type { StartAnswer } from '../../../hub/src/tracking/start.ts';
import type { Move, MoveAct, MoveLine } from '../../../hub/src/web/space-moves.ts';
import { LANES, type Lane } from '../../../hub/src/web/space-moves.ts';
import { isUnread, type WidgetData } from '../../../hub/src/web/today-model.ts';
import { composerDrafts, NEW_CHAT_DRAFT_KEY } from '../chat/composer/draft-store.ts';
import { AskChief } from '../frame/ask-chief.tsx';
import { dock, NEW_CHAT } from '../frame/dock-store.ts';
import { useActs } from '../lib/acts.tsx';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';
import { Icon } from '../kit/icon.tsx';
import { KeyChip } from '../kit/marks.tsx';
import { asksFirst, readStart, runFix, StartAsk } from '../views/start-ask.tsx';
import { Missing } from './pinned.tsx';
import { SpaceHere } from './space.tsx';

/** The spaces whose ways to start something new the board shows as a part of their own, at its foot. */
export const StartApart = createContext<ReadonlySet<string>>(new Set());

const LANE_WORD: Readonly<Record<Lane, string>> = { do: 'Unstick', decide: 'Decide', tidy: 'Tidy, in batches' };
const HANDS = "Puts the words in a new Sprout conversation, for you to send.";

/** Starts each item as its own page would: with nothing to know first it starts; with anything, its ask opens, and the rest wait for it. */
function StartAll({ act, primary }: { readonly act: Extract<MoveAct, { kind: 'start' }>; readonly primary: boolean }) {
  const w = useWrite();
  const { refresh } = useActs();
  const [asked, setAsked] = useState<{ readonly a: StartAnswer; readonly rest: readonly string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const go = async (keys: readonly string[]): Promise<void> => {
    setError(null);
    const not: string[] = [];
    for (const [i, key] of keys.entries()) {
      try {
        const a = await readStart(key);
        if (!a) continue;
        if (!a.can) not.push(`${a.not ?? `${key} cannot start now`}.`);
        else if (asksFirst(a)) return setAsked({ a, rest: keys.slice(i + 1) });
        else await runFix(w, a.go);
      } catch (e) {
        not.push(e instanceof Error ? e.message : `${key} could not be read.`);
      }
    }
    if (not.length) setError(not.join(' '));
    await refresh();
  };
  const close = (): void => {
    const rest = asked?.rest ?? [];
    setAsked(null);
    if (rest.length) void go(rest);
  };
  return (
    <>
      <button type="button" className={`btn sm${primary && !asked ? ' primary' : ''}`} aria-expanded={!!asked} disabled={w.busy} onClick={() => (asked ? close() : void go(act.keys))}>
        {asked ? null : <Icon name="play" size={12} />}
        {asked ? 'Cancel' : act.label}
      </button>
      <WriteError text={error ?? w.error} />
      {asked ? (
        <StartAsk a={asked.a} close={close} />
      ) : null}
    </>
  );
}

function Act({ act, slug, ghost, lead }: { readonly act: MoveAct; readonly slug: string; readonly ghost: boolean; readonly lead: boolean }) {
  const { create } = useActs();
  const primary = lead && act.primary === true;
  const cls = `btn sm${primary ? ' primary' : ghost ? ' ghost' : ''}`;
  switch (act.kind) {
    case 'link':
      return (
        <a className={cls} href={act.href}>
          {act.label}
        </a>
      );
    case 'chief':
      return (
        <AskChief className={cls} ask={act.ask} size={13}>
          {act.label}
        </AskChief>
      );
    case 'sprout':
      return (
        <button type="button" className={cls} title={HANDS} onClick={() => { composerDrafts.setSpace(NEW_CHAT_DRAFT_KEY, slug); dock.handOver(act.ask, NEW_CHAT); }}>
          <Icon name="chat" size={13} />
          {act.label}
        </button>
      );
    case 'create':
      return (
        <button type="button" className={cls} onClick={() => create({ form: act.form, space: slug })}>
          {act.label}
        </button>
      );
    case 'start':
      return <StartAll act={act} primary={primary} />;
  }
}

/** A move's acts: in the move to make first, the act it names leads; in a lane, the first is plain and the rest quieter. */
function Acts({ acts, slug, lead = false, quiet = false, children }: { readonly acts: readonly MoveAct[]; readonly slug: string; readonly lead?: boolean; readonly quiet?: boolean; readonly children?: ReactNode }) {
  return (
    <div className="mv-acts">
      {acts.map((a, i) => (
        <Act key={a.label} act={a} slug={slug} ghost={quiet && i > 0} lead={lead} />
      ))}
      {children}
    </div>
  );
}

const Key = ({ l }: { readonly l: MoveLine }) => <KeyChip k={l.key} {...(l.href ? { href: l.href } : {})} {...(l.title ? { card: { title: l.title } } : {})} />;

/** The move to make first: its title, why, the items it names, and its acts. */
function Lead({ m, slug }: { readonly m: Move; readonly slug: string }) {
  return (
    <section className="mv-lead" data-lane={m.lane} aria-label="Do this first">
      <p className="mv-kick">
        <i className="mv-d" />
        Do this first · {m.kick}
      </p>
      <h3>{m.title}</h3>
      {m.why ? <p className="mv-why">{m.why}</p> : null}
      {m.lines.length ? (
        <ol className="mv-lines">
          {m.lines.map((l) => (
            <li key={l.key}>
              <Key l={l} />
              <span>{l.title}</span>
              <span className="mv-st">{l.note ?? ''}</span>
            </li>
          ))}
        </ol>
      ) : null}
      <Acts acts={m.acts} slug={slug} lead>
        {m.more ? <span className="mv-meta">{`${m.more} more wait`}</span> : m.meta ? <span className="mv-meta">{m.meta}</span> : null}
      </Acts>
    </section>
  );
}

/** A row names its items by title when it names two or fewer; past that, by key and note, so it stays a few lines. */
const TITLED = 2;

/** One move in a lane: its sentence, the items it names, and its acts; only the move to make first leads with a filled button. */
function Row({ m, slug }: { readonly m: Move; readonly slug: string }) {
  const titled = m.lines.length <= TITLED;
  return (
    <div className="mv" data-lane={m.lane}>
      <i className="mv-d" />
      <p className="mv-t">{m.title}</p>
      <p className="mv-e">
        {m.why ? <span>{m.why} </span> : null}
        {m.lines.map((l, i) => (
          <span key={l.key} className="mv-l">
            <Key l={l} />
            {titled && l.title ? ` ${l.title}` : ''}
            {l.note ? (titled ? ` (${l.note})` : ` ${l.note}`) : ''}
            {i < m.lines.length - 1 ? (titled ? ' · ' : ', ') : ''}
          </span>
        ))}
        {m.more ? <span>{` and ${m.more} more.`}</span> : null}
      </p>
      <Acts acts={m.acts} slug={slug} quiet />
    </div>
  );
}

export function MovesWidget({ data }: { readonly data: WidgetData['space-moves'] }) {
  const here = useContext(SpaceHere);
  const apart = useContext(StartApart);
  if (isUnread(data)) return <Missing kind="space-moves" size="l" icon="flag" why={data.missing} />;
  const v = data.moves;
  const slug = data.space.slug;
  const named = here !== slug;
  return (
    <section className="wg wg-sp wg-space-moves" aria-label={named ? `Next moves, ${data.space.name}` : 'Next moves'}>
      {named ? <h2 className="wg-name">{`Next moves: ${data.space.name}`}</h2> : null}
      {v.lead ? <Lead m={v.lead} slug={slug} /> : <p className="ov-none">Nothing waits here. Start something new below.</p>}
      {LANES.map((lane) =>
        v.lanes[lane].length ? (
          <section key={lane} className="mv-sec" aria-label={LANE_WORD[lane]}>
            <h3>
              <i className="mv-d" data-lane={lane} />
              {LANE_WORD[lane]} <span>{v.lanes[lane].length}</span>
            </h3>
            {v.lanes[lane].map((m) => (
              <Row key={m.id} m={m} slug={slug} />
            ))}
          </section>
        ) : null,
      )}
      {v.own ? <p className="mv-own">{v.own}</p> : null}
      {v.start.length && !apart.has(slug) ? (
        <section className="mv-sec" aria-label="Start something new">
          <h3>Start something new</h3>
          <Acts acts={v.start} slug={slug} />
        </section>
      ) : null}
    </section>
  );
}

/** The ways to start something new in a space, as a part of their own. */
export function StartWidget({ data }: { readonly data: WidgetData['space-start'] }) {
  const here = useContext(SpaceHere);
  if (isUnread(data)) return <Missing kind="space-start" size="l" icon="plus" why={data.missing} />;
  if (!data.start.length) return null;
  const named = here !== data.space.slug;
  return (
    <section className="wg wg-sp wg-space-start mv-sec" aria-label={named ? `Start something new, ${data.space.name}` : 'Start something new'}>
      <h3>{named ? `Start something new: ${data.space.name}` : 'Start something new'}</h3>
      <Acts acts={data.start} slug={data.space.slug} />
    </section>
  );
}
